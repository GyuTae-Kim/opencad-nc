/**
 * 575차: 두 프로그램을 **공구가 지나는 길**로 견준다(순수 셈 — DOM 없음). 글이 아니라 해석한 이동을 견주므로 줄 번호·빈칸·주석·소수점 꼴·절대/증분·방언만
 * 다르게 적은 같은 길은 같다고 나온다.
 *
 * 1. 걸음(`Steps`): 이동을 길의 조각으로 — 움직이지 않는 이동은 빼고, 한 직선으로 이어진 이동은 하나로(점을 하나 더 적은 직선), 같은 원을 이어 도는 호는 한 바퀴까지
 *    하나로(반원 둘 = 온 원), 여러 바퀴 나선은 한 바퀴씩 나눈다. 직선 조각으로 나눈 원호(bentArcs)는 처음 원호 하나다.
 * 2. 열쇠: 공구 · 급속/절삭 · 시작점 · 끝점 · 호면 1/2·1/4 자리의 점(원 하나가 정해진다)과 바퀴 수. 점은 mm로 바꿔 허용치 안이면 같은 번호(`Points`).
 * 3. 차례 맞춤(`align`): 공통 앞뒤를 자르고, 한 번씩만 나오는 열쇠로 나누고(가장 긴 늘어나는 차례), 작은 자리는 최소 편집(Myers O(ND)).
 * 4. 남은 것끼리 한 번 더 맞춰 자리만 옮긴 이동을 가르고, 맞은 걸음은 이송·회전수·보정·냉각을 견준다.
 * 5. 회전축 각(576차, `turnsOf`): 길은 직선 축만 지나므로 각만 다른 프로그램이 「같음」으로 나왔다 — 절삭 걸음마다(그리고 끝에서) 그때의 각과, 앞 절삭 뒤에 거친 각들을 견준다.
 * 5-2. 이은 자리(585차, `seamsOf`): 차례로 돌리는 프로그램들을 이은 쪽(chain.ts)에서 프로그램이 바뀌는 곳의 급속만 다른 것은 차이로 세지 않고 따로 적는다 — 분명히 해롭지 않을 때만.
 * 5-3. 추정 안전 높이(G28·G53)는 프로그램에서 가장 높은 곳 위로 정한 값이라 두 쪽이 다를 수 있다 — 같은 높이로 본다(585차).
 * 6. 길에 들지 않는 줄(`unreadLines`): 그리지 않거나 어림했다고 알린 줄 가운데 한쪽에만 있는 것 — 있으면 부르는 쪽이 「같음」이라고 하지 않는다.
 *
 * 셈의 크기: 이동 수를 n = nA + nB라 하면 점·열쇠 번호 매기기 O(n)(해시), 차례 맞춤 O(n log n)(나누기 한 겹마다 O(n), 겹은 `DEPTH`까지),
 * 나눌 열쇠가 없는 자리(같은 길을 되풀이하는 프로그램)는 길이 m인 자리에 O(m · `CAP`). 기억은 이동마다 O(1). 잘라 내거나 거절하는 크기는 없다 —
 * 제너레이터가 `CHUNK` 걸음마다 쉬어 부르는 쪽(app/compare-ui.ts)이 화면을 막지 않게 나눠 돌린다.
 */
import type { NcBentArcs, NcFaces, NcTool, NcWarningItem } from './model';
import { FLAG_COMP_LEFT, FLAG_COMP_RIGHT, FLAG_COOLANT, FLAG_INVERSE_TIME, FLAG_MACHINE_EST, FLAG_OFF_WORK, FLAG_PER_REV, FLAG_START_EST, FLAG_TOOL_LENGTH, FLAG_TOOL_TILT, MODAL_CSS, MOVE_ARC, MOVE_RAPID, PLANE_AXES } from './model';

/** 견줄 한쪽(app/protocol.ts NcPayload가 이 꼴이다) */
export interface ComparePath {
  kind: string;
  dialect: string;
  units: 'mm' | 'inch';
  moves: {
    count: number;
    kind: Uint8Array;
    points: Float64Array;
    line: Uint32Array;
    tool: Int32Array;
    feed: Float32Array;
    spindle: Float32Array;
    flags: Uint16Array;
    modal: Uint16Array;
    hNum: Int16Array;
    dNum: Int16Array;
    arc: Int32Array;
    wcs: Uint8Array;
  };
  arcs: { center: Float64Array; plane: Uint8Array; sweep: Float64Array };
  bentArcs?: NcBentArcs;
  /** 회전축 낱말(NcProgram.turns). 양쪽 모두 이렇게 읽었을 때만 견준다 */
  turns?: Float64Array;
  tools: readonly NcTool[];
  /** 이동마다의 면(NcProgram.faces) — 이은 자리가 돌려 세운 자리면 본다 */
  faces?: NcFaces;
  lathe?: boolean;
  /** 차례로 돌리는 프로그램들을 이었으면 둘째 프로그램부터의 첫 이동(NcProgram.seams) */
  seams?: readonly number[];
}

/** 쉬는 걸음(이만큼 돌 때마다 yield) */
export const CHUNK = 1 << 14;
/** 최소 편집을 찾는 차이 수의 끝 — 넘으면 가장 멀리 간 길을 받고 그 자리부터 다시(셈 크기의 자리표: 되풀이만 있는 자리 O(m · CAP)) */
const CAP = 256;
/** 한 번씩만 나오는 열쇠로 나누는 겹 */
const DEPTH = 40;
const TAU = Math.PI * 2;

/** 끝점 허용치(mm): 가장 잔 입력 단위(0.0001 mm)의 반. 한쪽만 인치면 인치 넷째 자리 반올림(0.00005 in) */
const POINT_TOL = 0.00005;
const MIXED_TOL = 0.0013;
/** 호가 벌어진 거리 허용치(mm): R로 적은 호와 I·J로 적은 호의 중심 반올림(0.001 mm의 반) */
const ARC_TOL = 0.0005;
/** 회전축 각(도): 셋째 자리로 반올림한 값까지 */
const TURN_TOL = 0.00051;
/** 공구 방향 벡터(길이 1)의 성분: 셋째 자리로 반올림한 벡터까지 — 성분마다 0.0005 어긋나면 길이 1로 맞춘 뒤 많아야 0.0005·√3 = 0.00087(약 0.05도) */
const DIR_TOL = 0.0009;
/** NcProgram.turns의 코드: 각이 아니라 공구 방향 벡터 */
const DIR = 3;
/** NcProgram.turns의 칸 수 */
const TURN_ROW = 5;
/** 한 직선으로 이어졌는지(mm — 셈 오차만) */
const LINE_TOL = 1e-6;

export const mixHash = (h: number, v: number): number => {
  h = Math.imul(h ^ (v | 0), 0x9e3779b1);
  return h ^ (h >>> 15);
};

/** 점(mm) → 번호. 허용치 안이면 앞에 온 점의 번호(칸 해시 — 칸 경계 가까이면 옆 칸도 본다) */
export class Points {
  n = 0;
  xyz = new Float64Array(3 * 1024);
  private table = new Int32Array(4096);
  private readonly cell: number;
  constructor(private readonly tol: number) {
    this.cell = tol * 8;
  }

  private slot(a: number, b: number, c: number): number {
    return mixHash(mixHash(mixHash(0x51ed270b, a), b), c) & (this.table.length - 1);
  }

  private look(a: number, b: number, c: number, x: number, y: number, z: number): number {
    const t = this.table;
    const p = this.xyz;
    const e = this.tol;
    for (let s = this.slot(a, b, c); t[s]; s = (s + 1) & (t.length - 1)) {
      const k = (t[s]! - 1) * 3;
      if (Math.abs(p[k]! - x) <= e && Math.abs(p[k + 1]! - y) <= e && Math.abs(p[k + 2]! - z) <= e) return t[s]! - 1;
    }
    return -1;
  }

  private put(id: number): void {
    const g = (v: number): number => Math.floor(v / this.cell);
    let s = this.slot(g(this.xyz[id * 3]!), g(this.xyz[id * 3 + 1]!), g(this.xyz[id * 3 + 2]!));
    while (this.table[s]) s = (s + 1) & (this.table.length - 1);
    this.table[s] = id + 1;
  }

  /** 허용치 안에 있는 점의 번호(없으면 −1 — 새로 넣지 않는다) */
  find(x: number, y: number, z: number): number {
    const c = this.cell;
    const v = [x, y, z];
    const lo = [0, 0, 0];
    const hi = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.floor((v[k]! - this.tol) / c);
      hi[k] = Math.floor((v[k]! + this.tol) / c);
    }
    for (let a = lo[0]!; a <= hi[0]!; a++)
      for (let b = lo[1]!; b <= hi[1]!; b++)
        for (let d = lo[2]!; d <= hi[2]!; d++) {
          const i = this.look(a, b, d, x, y, z);
          if (i >= 0) return i;
        }
    return -1;
  }

  id(x: number, y: number, z: number): number {
    const was = this.find(x, y, z);
    if (was >= 0) return was;
    const id = this.n++;
    if (id * 3 + 3 > this.xyz.length) {
      const q = new Float64Array(this.xyz.length * 2);
      q.set(this.xyz);
      this.xyz = q;
    }
    this.xyz.set([x, y, z], id * 3);
    if (this.n * 2 > this.table.length) {
      this.table = new Int32Array(this.table.length * 2);
      for (let i = 0; i < this.n; i++) this.put(i);
    } else this.put(id);
    return id;
  }
}

/** 정수 묶음(7칸) → 번호 */
export class Keys {
  n = 0;
  private rows = new Int32Array(7 * 1024);
  private table = new Int32Array(4096);

  private slot(r: ArrayLike<number>, at: number): number {
    let h = 0x2545f491;
    for (let k = 0; k < 7; k++) h = mixHash(h, r[at + k]!);
    return h & (this.table.length - 1);
  }

  id(r: ArrayLike<number>): number {
    let s = this.slot(r, 0);
    for (; this.table[s]; s = (s + 1) & (this.table.length - 1)) {
      const at = (this.table[s]! - 1) * 7;
      let k = 0;
      while (k < 7 && this.rows[at + k] === r[k]) k++;
      if (k === 7) return this.table[s]! - 1;
    }
    const id = this.n++;
    if (id * 7 + 7 > this.rows.length) {
      const q = new Int32Array(this.rows.length * 2);
      q.set(this.rows);
      this.rows = q;
    }
    this.rows.set(r, id * 7);
    this.table[s] = id + 1;
    if (this.n * 2 > this.table.length) {
      this.table = new Int32Array(this.table.length * 2);
      for (let i = 0; i < this.n; i++) {
        let q = this.slot(this.rows, i * 7);
        while (this.table[q]) q = (q + 1) & (this.table.length - 1);
        this.table[q] = i + 1;
      }
    }
    return id;
  }
}

/** 한 프로그램의 걸음들. 좌표는 mm(인치 프로그램도) */
export interface Steps {
  n: number;
  /** 걸음이 덮는 이동 [first, last] */
  first: Int32Array;
  last: Int32Array;
  /** 1 = 절삭(이송·호·드릴), 0 = 급속 */
  cut: Uint8Array;
  /** 시작·끝 xyz */
  ends: Float64Array;
  /** 호면 호 번호, 아니면 -1. 호마다 중심 xyz·법선 xyz·부호 있는 중심각(법선 둘레 반시계 +) */
  arc: Int32Array;
  arcs: Float64Array;
  /** 길이(mm) */
  length: Float64Array;
  /** 걸음이 끝날 때의 회전축 각(PathCompare.angles의 번호)과 앞 절삭 뒤에 거친 각들(PathCompare.via의 번호) — 어느 쪽이든 회전축 낱말이 있을 때만 */
  turn?: Int32Array;
  via?: Int32Array;
}

export const ARC_ROW = 7;

/** 호 위의 점(t = 0…1): 반지름과 높이는 시작에서 끝으로 고르게 바뀐다(나선·끝점 오차) */
export function arcAt(s: ArrayLike<number>, si: number, arcs: ArrayLike<number>, ai: number, t: number, out: number[]): number {
  const c = [arcs[ai]!, arcs[ai + 1]!, arcs[ai + 2]!];
  const n = [arcs[ai + 3]!, arcs[ai + 4]!, arcs[ai + 5]!];
  const sweep = arcs[ai + 6]!;
  const u = [s[si]! - c[0]!, s[si + 1]! - c[1]!, s[si + 2]! - c[2]!];
  const w = [s[si + 3]! - c[0]!, s[si + 4]! - c[1]!, s[si + 5]! - c[2]!];
  const hs = u[0]! * n[0]! + u[1]! * n[1]! + u[2]! * n[2]!;
  const he = w[0]! * n[0]! + w[1]! * n[1]! + w[2]! * n[2]!;
  for (let k = 0; k < 3; k++) {
    u[k]! -= hs * n[k]!;
    w[k]! -= he * n[k]!;
  }
  const rs = Math.hypot(u[0]!, u[1]!, u[2]!);
  const re = Math.hypot(w[0]!, w[1]!, w[2]!);
  const v = [n[1]! * u[2]! - n[2]! * u[1]!, n[2]! * u[0]! - n[0]! * u[2]!, n[0]! * u[1]! - n[1]! * u[0]!];
  const g = rs > 0 ? (rs + (re - rs) * t) / rs : 0;
  const cs = Math.cos(sweep * t) * g;
  const sn = Math.sin(sweep * t) * g;
  const h = hs + (he - hs) * t;
  for (let k = 0; k < 3; k++) out[k] = c[k]! + u[k]! * cs + v[k]! * sn + n[k]! * h;
  return rs;
}

/** 점 i(이동 i의 출발)가 추정 안전 높이인가 */
export const isHigh = (f: Uint16Array, n: number, i: number): boolean => (i > 0 && (f[i - 1]! & (FLAG_MACHINE_EST | FLAG_START_EST)) === FLAG_MACHINE_EST) || (i < n && !!(f[i]! & FLAG_START_EST));

/** 밀링 프로그램의 추정 안전 높이(mm — 프로그램에 한 값이다, emitter.ts fixMachine). 없으면 NaN */
function* safeZ(p: ComparePath): Generator<void, number> {
  const { count, flags, points } = p.moves;
  for (let i = 0; !p.lathe && i <= count; i++) {
    if (!(i % CHUNK)) yield;
    if (isHigh(flags, count, i)) return points[i * 3 + 2]! * (p.units === 'inch' ? 25.4 : 1);
  }
  return NaN;
}

/**
 * 587차: 추정 안전 높이에서 기울인 평면에 들어온 뒤 평면의 X·Y만(또는 Z만) 적은 점 → 견줄 자리(mm). 적지 않은 축의 자리는 추정 높이에서 온 것인데, 그 높이는 그 이동까지 읽은 만큼에서 정한
 * 임시 값이라 두 쪽이 다르다 — 그 축만 맞춘 높이의 자리로 바꾼다
 */
function enteredOf(p: ComparePath, at: (i: number, k: number) => number, mm: number): Map<number, number[]> | null {
  const l = p.faces?.loose;
  if (!l) return null;
  const out = new Map<number, number[]>();
  let was = -2;
  let home: number[] | null = null;
  for (let q = 0; q < l.length; q += 5) {
    const [i, known] = [l[q]!, l[q + 1]!];
    if (i !== was + 1) home = isHigh(p.moves.flags, p.moves.count, i - 1) ? [0, 1, 2].map((k) => at(i - 1, k)) : null;
    was = i;
    // X나 Y 하나만 적은 점은 평면의 X 쪽을 몰라 그대로 둔다
    if (!home || (known !== 0 && known !== 3 && known !== 4)) continue;
    const v = [0, 1, 2].map((k) => p.moves.points[i * 3 + k]! * mm);
    const rise = [0, 1, 2].reduce((n, k) => n + (home![k]! - v[k]!) * l[q + 2 + k]!, 0);
    out.set(i, known ? v.map((x, k) => (known === 3 ? x + rise * l[q + 2 + k]! : home![k]! - rise * l[q + 2 + k]!)) : home);
  }
  return out;
}

/** 이동 → 걸음. high = 이 프로그램의 추정 안전 높이와 그 대신 쓸 높이(mm) */
function* pathSteps(p: ComparePath, high: readonly [number, number] = [NaN, NaN]): Generator<void, Steps> {
  const m = p.moves;
  const mm = p.units === 'inch' ? 25.4 : 1;
  const lifted = (i: number, k: number): number => {
    const v = m.points[i * 3 + k]! * mm;
    return k === 2 && v === high[0] && isHigh(m.flags, m.count, i) ? high[1] : v;
  };
  const inherited = enteredOf(p, lifted, mm);
  const at = (i: number, k: number): number => inherited?.get(i)?.[k] ?? lifted(i, k);
  let cap = Math.max(16, m.count);
  const s: Steps = { n: 0, first: new Int32Array(cap), last: new Int32Array(cap), cut: new Uint8Array(cap), ends: new Float64Array(cap * 6), arc: new Int32Array(cap), arcs: new Float64Array(ARC_ROW * 256), length: new Float64Array(cap) };
  let arcN = 0;
  const grow = <T extends Int32Array | Uint8Array | Float64Array>(a: T, len: number): T => {
    const b = new (a.constructor as new (n: number) => T)(len);
    b.set(a as never);
    return b;
  };
  /** 걸음 하나를 더한다 */
  const push = (first: number, last: number, cut: number, e: readonly number[], arc: readonly number[] | null, length: number): void => {
    if (s.n === cap) {
      cap *= 2;
      s.first = grow(s.first, cap);
      s.last = grow(s.last, cap);
      s.cut = grow(s.cut, cap);
      s.arc = grow(s.arc, cap);
      s.length = grow(s.length, cap);
      s.ends = grow(s.ends, cap * 6);
    }
    const i = s.n++;
    s.first[i] = first;
    s.last[i] = last;
    s.cut[i] = cut;
    s.ends.set(e, i * 6);
    s.length[i] = length;
    s.arc[i] = -1;
    if (arc) {
      if ((arcN + 1) * ARC_ROW > s.arcs.length) s.arcs = grow(s.arcs, s.arcs.length * 2);
      s.arcs.set(arc, arcN * ARC_ROW);
      s.arc[i] = arcN++;
    }
  };
  const bent = p.bentArcs;
  let bi = 0;
  const q = [0, 0, 0];
  // 576차: 회전축이 도는 자리에서는 이어진 절삭도 나눈다(걸음마다 각이 하나 — 같은 직선이라도 도는 자리가 다르면 다른 가공이다)
  const t = p.turns;
  const now = [0, 0, 0];
  const dir = [0, 0, 1];
  let ti = 0;
  const turned = (i: number): boolean => {
    let r = false;
    for (; t && ti < t.length && t[ti]! <= i; ti += TURN_ROW)
      for (let k = 0; k < 3; k++) {
        const v = t[ti + 1 + k]!;
        const code = t[ti + 4]!;
        const was = code === DIR ? dir : now;
        if (Number.isNaN(v) || ((!code || code === DIR) && Math.abs(v - was[k]!) <= 1e-9)) continue;
        was[k] = v;
        r = true;
      }
    return r;
  };
  for (let i = 0; i < m.count; i++) {
    if (!(i % CHUNK)) yield;
    const cut = m.kind[i] === MOVE_RAPID ? 0 : 1;
    let last = i;
    let c: number[] | null = null;
    while (bent && bi < bent.count && bent.move[bi]! < i) bi++;
    if (bent && bi < bent.count && bent.move[bi] === i) {
      last = i + bent.moves[bi]! - 1;
      c = [bent.center[bi * 3]! * mm, bent.center[bi * 3 + 1]! * mm, bent.center[bi * 3 + 2]! * mm, bent.normal[bi * 3]!, bent.normal[bi * 3 + 1]!, bent.normal[bi * 3 + 2]!, bent.sweep[bi]!];
    } else if (m.kind[i] === MOVE_ARC && m.arc[i]! >= 0) {
      const a = m.arc[i]!;
      const n = [0, 0, 0];
      n[(PLANE_AXES[p.arcs.plane[a]!] ?? PLANE_AXES[0]!)[2]] = 1;
      c = [p.arcs.center[a * 3]! * mm, p.arcs.center[a * 3 + 1]! * mm, p.arcs.center[a * 3 + 2]! * mm, ...n, p.arcs.sweep[a]!];
    }
    const e = [at(i, 0), at(i, 1), at(i, 2), at(last + 1, 0), at(last + 1, 1), at(last + 1, 2)];
    const chord = Math.hypot(e[3]! - e[0]!, e[4]! - e[1]!, e[5]! - e[2]!);
    const k = s.n - 1;
    const tool = !(turned(i) && cut) && k >= 0 && m.tool[s.last[k]!] === m.tool[i] && s.cut[k] === cut;
    if (c && c[6]) {
      const r = arcAt(e, 0, c, 0, 0, q);
      const rise = (e[3]! - e[0]!) * c[3]! + (e[4]! - e[1]!) * c[4]! + (e[5]! - e[2]!) * c[5]!;
      const len = Math.hypot(r * c[6]!, rise);
      // 같은 원을 같은 쪽·같은 오름으로 이어 도는 호는 한 바퀴까지 하나로
      if (tool && s.arc[k]! >= 0) {
        const w = s.arc[k]! * ARC_ROW;
        const g = s.arcs;
        const sum = g[w + 6]! + c[6]!;
        const h = (c[0]! - g[w]!) * c[3]! + (c[1]! - g[w + 1]!) * c[4]! + (c[2]! - g[w + 2]!) * c[5]!;
        const off = Math.hypot(c[0]! - g[w]! - h * c[3]!, c[1]! - g[w + 1]! - h * c[4]!, c[2]! - g[w + 2]! - h * c[5]!);
        const prev = s.ends;
        const rise0 = (prev[k * 6 + 3]! - prev[k * 6]!) * c[3]! + (prev[k * 6 + 4]! - prev[k * 6 + 1]!) * c[4]! + (prev[k * 6 + 5]! - prev[k * 6 + 2]!) * c[5]!;
        const same = Math.hypot(c[3]! - g[w + 3]!, c[4]! - g[w + 4]!, c[5]! - g[w + 5]!) < 1e-9;
        if (same && off <= ARC_TOL && g[w + 6]! * c[6]! > 0 && Math.abs(sum) <= TAU + 1e-9 && Math.abs(rise * g[w + 6]! - rise0 * c[6]!) <= LINE_TOL * TAU) {
          g[w + 6] = sum;
          s.ends.set(e.slice(3), k * 6 + 3);
          s.last[k] = last;
          s.length[k]! += len;
          i = last;
          continue;
        }
      }
      // 여러 바퀴 나선은 한 바퀴씩
      const turns = Math.max(1, Math.ceil(Math.abs(c[6]!) / TAU - 1e-9));
      let from = e.slice(0, 3);
      for (let t = 1; t <= turns; t++) {
        const t1 = Math.min(1, (t * TAU) / Math.abs(c[6]!));
        const t0 = Math.min(1, ((t - 1) * TAU) / Math.abs(c[6]!));
        if (t < turns) arcAt(e, 0, c, 0, t1, q);
        const to = t < turns ? [...q] : e.slice(3);
        push(i, last, cut, [...from, ...to], [...c.slice(0, 6), turns > 1 ? c[6]! * ((t < turns ? t1 : 1) - t0) : c[6]!], len / turns);
        from = to;
      }
      i = last;
      continue;
    }
    if (chord <= LINE_TOL) continue;
    // 한 직선으로 이어진 이동은 하나로: 앞 끝점이 처음 점 → 새 끝점의 직선 위에 있고 앞으로 간다
    if (tool && s.arc[k]! < 0) {
      const o = k * 6;
      const g = s.ends;
      const d = [e[3]! - g[o]!, e[4]! - g[o + 1]!, e[5]! - g[o + 2]!];
      const f = [e[0]! - g[o]!, e[1]! - g[o + 1]!, e[2]! - g[o + 2]!];
      const l2 = d[0]! * d[0]! + d[1]! * d[1]! + d[2]! * d[2]!;
      const t = l2 > 0 ? (f[0]! * d[0]! + f[1]! * d[1]! + f[2]! * d[2]!) / l2 : -1;
      if (t > 0 && t < 1 && Math.hypot(f[0]! - d[0]! * t, f[1]! - d[1]! * t, f[2]! - d[2]! * t) <= LINE_TOL) {
        s.ends.set(e.slice(3), o + 3);
        s.last[k] = last;
        s.length[k]! += chord;
        continue;
      }
    }
    push(i, last, cut, e, null, chord);
  }
  return s;
}

/**
 * 576차: 걸음마다 회전축 각. 처음 각은 0도로 본다(감기와 같게 — 정한 것). 돌지 않는 G92·G52·G10의 회전축 값은 거친 것에 글로 넣는다.
 * 각만 도는 블록은 이동이 아니라 다음 절삭 걸음에(뒤에 절삭이 없으면 마지막 걸음에) 붙는다. 한 방향으로 나눠 돈 것(A45 뒤 A90)은 한 번에 돈 것과 같다.
 * 마지막 걸음이 절삭이고 그 뒤에 더 돌면 깎은 각을 거친 각으로 남긴다 — 끝 각만 보면 다른 각에서 깎은 것이 같다고 나온다.
 * 577차: 벡터로 적은 공구 방향은 벡터끼리 견준다(번호 = −1 − dirs의 번호). 벡터를 각으로 바꾸는 것은 기계마다 달라 하지 않되, 똑바로 선 벡터(0, 0, 1)는 모든 각이 0인 것과 같다고 본다(정한 것)
 */
function* turnsOf(p: ComparePath, s: Steps, angles: Points, dirs: Points, via: string[], viaId: Map<string, number>): Generator<void> {
  const t = p.turns ?? new Float64Array(0);
  const turn = (s.turn = new Int32Array(s.n));
  const past = (s.via = new Int32Array(s.n));
  const now = [0, 0, 0];
  let id = angles.id(0, 0, 0);
  /** 마지막으로 방향이 바뀐 각 */
  let was = id;
  let seen: (number | string)[] = [];
  let q = 0;
  const take = (end: number): void => {
    for (; q < t.length && t[q]! <= end; q += TURN_ROW) {
      const v = [t[q + 1]!, t[q + 2]!, t[q + 3]!];
      const code = t[q + 4]!;
      if (code === DIR) {
        const up = Math.abs(v[0]!) <= DIR_TOL && Math.abs(v[1]!) <= DIR_TOL && v[2]! > 0;
        if (up) now.fill(0);
        const to = up ? angles.id(0, 0, 0) : -1 - dirs.id(v[0]!, v[1]!, v[2]!);
        if (to !== id) seen.push((was = to));
        id = to;
        continue;
      }
      if (code) seen.push(`G${code}${v.map((x, k) => (Number.isNaN(x) ? '' : ` ${'ABC'[k]}${deg(x)}`)).join('')}`);
      if (code === 10 || code === 52) continue;
      for (let k = 0; k < 3; k++) if (!Number.isNaN(v[k]!)) now[k] = v[k]!;
      const to = angles.id(now[0]!, now[1]!, now[2]!);
      if (to !== id && !code) {
        if (seen[seen.length - 1] === id && along(angles.xyz, was, id, to)) seen.pop();
        else was = id;
        seen.push(to);
      }
      id = to;
    }
  };
  /** 지금 각에 이르기까지 거친 것(비운다) */
  const passed = (): (number | string)[] => {
    if (seen[seen.length - 1] === id) seen.pop();
    const l = seen;
    seen = [];
    return l;
  };
  for (let i = 0; i < s.n; i++) {
    if (!(i % CHUNK)) yield;
    const cut = s.cut[i];
    const end = i === s.n - 1;
    take(end && !cut ? Infinity : s.last[i]!);
    const at = (turn[i] = id);
    if (!cut && !end) continue;
    const list = passed();
    if (end && cut) {
      take(Infinity);
      const more = passed();
      if (id !== at || more.length) list.push(at);
      for (const v of more) list.push(v);
      turn[i] = id;
    }
    if (!list.length) continue;
    const key = list.join(' ');
    if (!viaId.has(key)) viaId.set(key, via.push(key) - 1);
    past[i] = viaId.get(key)!;
  }
}
/** a → b → c가 한 방향으로 곧게 도는가 */
function along(p: Float64Array, a: number, b: number, c: number): boolean {
  if (a < 0 || b < 0 || c < 0) return false;
  const u = [0, 1, 2].map((k) => p[b * 3 + k]! - p[a * 3 + k]!);
  const v = [0, 1, 2].map((k) => p[c * 3 + k]! - p[b * 3 + k]!);
  const n = Math.hypot(u[0]!, u[1]!, u[2]!) * Math.hypot(v[0]!, v[1]!, v[2]!);
  return n > 0 && u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]! >= n * (1 - 1e-9);
}
const deg = (v: number): string => String(+v.toFixed(3) || 0);

/** 걸음 i의 회전축 글: 거친 각들과 끝 각(「A90 C0」 — 어느 한쪽이라도 적은 축만). end면 끝 각만 */
export function turnText(c: PathCompare, side: 0 | 1, i: number, end = false): string {
  const s = side ? c.b : c.a;
  if (!s.turn) return '';
  const at = (id: number): string => angleText(c.angles.xyz, c.dirs.xyz, c.axes, id);
  if (end) return at(s.turn[i]!);
  // 거친 각은 번호(숫자)나 G 코드 글(G92 A0) — 많으면 처음과 끝만
  const list = viaWords(c.via[s.via![i]!]!).map((w) => (w[0] === 'G' ? w : at(+w)));
  if (list.length > 3) list.splice(1, list.length - 2, '…');
  return [...list, at(s.turn[i]!)].join(', ');
}
/** 거친 각들의 글(PathCompare.via) → 각의 번호나 G 코드 글마다 */
export const viaWords = (via: string): string[] => via.match(/G\d+(?: [ABC]-?[\d.]+)*|-?\d+/g) ?? [];
/** 각의 번호 → 「A90 C0」(axes 비트의 축만), 음수면 공구 방향 벡터 */
export function angleText(angles: ArrayLike<number>, dirs: ArrayLike<number>, axes: number, id: number): string {
  const dir = (v: ArrayLike<number>, o = 0): string => `(${[0, 1, 2].map((k) => String(+v[o + k]!.toFixed(4) || 0)).join(', ')})`;
  if (id < 0) return dir(dirs, (-1 - id) * 3);
  return axes ? ['A', 'B', 'C'].flatMap((n, k) => (axes & (1 << k) ? [n + deg(angles[id * 3 + k]!)] : [])).join(' ') : dir([0, 0, 1]);
}

/** 0 … n − 1 가운데 keep인 자리 */
function seats(n: number, keep?: (i: number) => boolean): Int32Array {
  const q = new Int32Array(n);
  let k = 0;
  for (let i = 0; i < n; i++) if (!keep || keep(i)) q[k++] = i;
  return k < n ? q.slice(0, k) : q;
}

/** 두 차례(열쇠 번호)를 맞춘다: out[a 자리] = b 자리(-1 = 짝 없음). ia·ib를 주면 그 자리들만(오름차순) */
export function* align(a: Int32Array, b: Int32Array, keys: number, out: Int32Array, ia?: Int32Array, ib?: Int32Array): Generator<void> {
  const ca = new Int32Array(keys);
  const cb = new Int32Array(keys);
  const where = new Int32Array(keys);
  const stack: [Int32Array, Int32Array, number][] = [[ia ?? seats(a.length), ib ?? seats(b.length), 0]];
  let work = 0;
  while (stack.length) {
    if (work > CHUNK) {
      work = 0;
      yield;
    }
    let [x, y, depth] = stack.pop()!;
    // 공통 앞뒤
    let lo = 0;
    while (lo < x.length && lo < y.length && a[x[lo]!] === b[y[lo]!]) {
      out[x[lo]!] = y[lo]!;
      if (!(++lo % CHUNK)) yield;
    }
    let hx = x.length;
    let hy = y.length;
    while (hx > lo && hy > lo && a[x[hx - 1]!] === b[y[hy - 1]!]) {
      out[x[--hx]!] = y[--hy]!;
      if (!(hx % CHUNK)) yield;
    }
    work += x.length - (hx - lo);
    x = x.subarray(lo, hx);
    y = y.subarray(lo, hy);
    if (!x.length || !y.length) continue;
    // 저쪽에 없는 열쇠는 짝이 없다 — 덜고 본다
    for (let i = 0; i < x.length; i++) {
      ca[a[x[i]!]!]!++;
      if (!(i % CHUNK)) yield;
    }
    for (let j = 0; j < y.length; j++) {
      cb[b[y[j]!]!]!++;
      if (!(j % CHUNK)) yield;
    }
    const fx = x.filter((i) => cb[a[i]!]! > 0);
    const fy = y.filter((j) => ca[b[j]!]! > 0);
    yield;
    const anchors: [Int32Array, Int32Array] | null = fx.length + fy.length > CAP && depth < DEPTH ? yield* uniquePairs(a, b, fx, fy, ca, cb, where) : null;
    for (const i of x) ca[a[i]!] = 0;
    for (const j of y) cb[b[j]!] = 0;
    work += 2 * (x.length + y.length);
    if (!fx.length || !fy.length) continue;
    if (anchors?.[0].length) {
      const [pa, pb] = anchors;
      let i0 = 0;
      let j0 = 0;
      for (let k = 0; k <= pa.length; k++) {
        const i1 = k < pa.length ? pa[k]! : fx.length;
        const j1 = k < pa.length ? pb[k]! : fy.length;
        if (i1 > i0 && j1 > j0) stack.push([fx.subarray(i0, i1), fy.subarray(j0, j1), depth + 1]);
        if (k < pa.length) out[fx[i1]!] = fy[j1]!;
        i0 = i1 + 1;
        j0 = j1 + 1;
      }
      continue;
    }
    // 최소 편집(차이가 CAP를 넘으면 가장 멀리 간 길을 받고 이어서)
    let at: [number, number] = [0, 0];
    while (at[0] < fx.length && at[1] < fy.length) {
      at = shortest(a, b, fx, fy, at[0], at[1], out);
      yield;
    }
  }
}

/** 이쪽저쪽에 한 번씩만 나오는 열쇠의 짝 가운데 차례가 함께 늘어나는 가장 긴 것(fx·fy의 자리) */
function* uniquePairs(a: Int32Array, b: Int32Array, fx: Int32Array, fy: Int32Array, ca: Int32Array, cb: Int32Array, where: Int32Array): Generator<void, [Int32Array, Int32Array]> {
  for (let j = 0; j < fy.length; j++) {
    where[b[fy[j]!]!] = j;
    if (!(j % CHUNK)) yield;
  }
  const px: number[] = [];
  for (let i = 0; i < fx.length; i++) {
    const k = a[fx[i]!]!;
    if (ca[k] === 1 && cb[k] === 1) px.push(i);
    if (!(i % CHUNK)) yield;
  }
  const py = Int32Array.from(px, (i) => where[a[fx[i]!]!]!);
  // 가장 긴 늘어나는 차례(끝값 이분 탐색)
  const tail = new Int32Array(px.length);
  const prev = new Int32Array(px.length);
  let n = 0;
  for (let i = 0; i < py.length; i++) {
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (py[tail[mid]!]! < py[i]!) lo = mid + 1;
      else hi = mid;
    }
    prev[i] = lo ? tail[lo - 1]! : -1;
    tail[lo] = i;
    if (lo === n) n++;
    if (!(i % CHUNK)) yield;
  }
  const outX = new Int32Array(n);
  const outY = new Int32Array(n);
  for (let k = n - 1, i = n ? tail[n - 1]! : -1; k >= 0; k--, i = prev[i]!) {
    outX[k] = px[i]!;
    outY[k] = py[i]!;
  }
  return [outX, outY];
}

/** Myers의 앞으로 가는 최소 편집: (x0, y0)부터 끝까지(또는 차이 CAP에서 가장 멀리 간 곳까지) 맞추고 간 곳을 돌려준다 */
function shortest(a: Int32Array, b: Int32Array, fx: Int32Array, fy: Int32Array, x0: number, y0: number, out: Int32Array): [number, number] {
  const n = fx.length - x0;
  const m = fy.length - y0;
  const NONE = -(1 << 30);
  const trace: Int32Array[] = [];
  let end: [number, number, number] = [0, 0, 0];
  const pick = (d: number, k: number): [number, number] => {
    // [시작 x, 앞 대각선] — 오른쪽(a 하나를 뺌)이 더 멀면 오른쪽
    const v = trace[d - 1]!;
    const get = (q: number): number => (q >= -(d - 1) && q <= d - 1 ? v[q + d - 1]! : NONE);
    const right = get(k - 1) + 1;
    const down = get(k + 1);
    const r = right >= 0 && right <= n ? right : NONE;
    const w = down >= 0 && down - k <= m ? down : NONE;
    return r > w ? [r, k - 1] : [w, k + 1];
  };
  done: for (let d = 0; ; d++) {
    const v = new Int32Array(2 * d + 1).fill(NONE);
    trace.push(v);
    let best = -1;
    for (let k = -d; k <= d; k += 2) {
      let x = d ? pick(d, k)[0] : 0;
      if (x < 0) continue;
      while (x < n && x - k < m && a[fx[x0 + x]!] === b[fy[y0 + x - k]!]) x++;
      v[k + d] = x;
      if (2 * x - k > best) {
        best = 2 * x - k;
        end = [d, k, x];
      }
      if (x >= n && x - k >= m) break done;
    }
    if (d === CAP) break;
  }
  let [d, k, x] = end;
  const to: [number, number] = [x0 + x, y0 + x - k];
  for (; ; d--) {
    const [s, pk] = d ? pick(d, k) : [0, 0];
    while (x > s) {
      x--;
      out[fx[x0 + x]!] = fy[y0 + x - k]!;
    }
    if (!d) return to;
    x = trace[d - 1]![pk + d - 1]!;
    k = pk;
  }
}

/** 걸음의 판정 */
export const SAME = 0;
/** 이쪽에만(A면 빠진 길, B면 더해진 길) */
export const ONLY = 1;
/** 자리(차례)만 다름 */
export const MOVED = 2;
/** 길은 같고 값(이송·회전수·보정·냉각)이 다름 */
export const CHANGED = 3;

/** 다른 값(비트) */
export const DIFF_FEED = 1;
export const DIFF_SPINDLE = 2;
export const DIFF_COMP = 4;
export const DIFF_LENGTH = 8;
export const DIFF_COOLANT = 16;
/** 회전축 각(576차) */
export const DIFF_TURN = 32;
/** 작업 좌표계(585차 — 원점 값은 기계에 있어 그림은 같아도 다른 자리를 깎는다) */
export const DIFF_WCS = 64;

/** 차이 하나의 칸: 종류(ONLY·MOVED·CHANGED), A 걸음 [a0, a1), B 걸음 [b0, b1), 그 안 A·B의 걸음 수, 다른 값, 그 값을 처음 본 이동(A·B) */
export const PLACE_ROW = 10;

interface ToolDiff {
  a?: NcTool;
  b?: NcTool;
}

export interface PathCompare {
  a: Steps;
  b: Steps;
  /** 걸음마다 판정 */
  stateA: Uint8Array;
  stateB: Uint8Array;
  /** 차이들(PLACE_ROW 칸씩 — A의 차례대로) */
  count: number;
  places: Int32Array;
  /** 걸음 수와 길이(mm) */
  removed: number;
  added: number;
  moved: number;
  changed: number;
  removedLength: number;
  addedLength: number;
  /** 이은 자리(585차)에서 다르지만 세지 않은 급속: [A 걸음 a0, a1, B 걸음 b0, b1]을 이어 적음 */
  seams: number[];
  /** 다른 공구(한쪽에만 있거나 지름·이송 길이·절삭 범위가 다름) */
  tools: ToolDiff[];
  /** 끝점 허용치(mm) */
  tol: number;
  /** 회전축 각의 표(A·B·C 도), 공구 방향 벡터의 표(길이 1), 거친 각들의 글(0 = 없음), 나온 축 비트(turnText) */
  angles: Points;
  dirs: Points;
  via: string[];
  axes: number;
}

/** 공구의 열쇠: 이름만 있는 공구(Heidenhain·Siemens의 100000번부터 — 나온 차례로 매긴 번호)는 이름 */
export const toolKey = (t: NcTool): string => (t.number >= 100000 && t.name ? `"${t.name}"` : `T${t.number}`);

/** 587차: 앞뒤 절삭 사이에서 공구가 한 자세로 선 동안의 급속 */
interface Reach {
  /** 옆으로 움직이는 가장 낮은 높이(공구가 선 쪽으로 잰다)와, 그것이 추정 안전 높이인가, 적은 높이 가운데 가장 높은 것 */
  low: number;
  high: boolean;
  top: number;
}
/** 587차: 앞뒤 절삭 사이의 급속(gapOf) */
interface Gap {
  by: Map<string, Reach>;
  /** 앞 절삭의 끝과 다음 절삭의 처음 */
  ends: readonly { key: string; z: number }[];
  /** 추정 안전 높이까지 물러났는가, 그 높이로 건너가거나 그 높이에서 회전축을 돌렸는가 */
  home: boolean;
  far: boolean;
  /** 각이 바뀐 이동들 */
  spin: readonly number[];
  /** 자세를 모르는 급속이나 추정 안전 높이가 아닌 자리에서 도는 회전축이 있다 */
  loose: boolean;
}
const UP = [0, 0, 1];
/** 이동 i의 면(NcProgram.faces) — 없으면 똑바로 선 면 */
function faceOf({ faces: f }: ComparePath, i: number): number {
  let [lo, hi] = [0, f ? f.move.length : 0];
  while (lo < hi) {
    const k = (lo + hi) >> 1;
    if (f!.move[k]! <= i) lo = k + 1;
    else hi = k;
  }
  return lo ? f!.face[lo - 1]! : 0;
}
/** 절삭 걸음 i0 뒤부터 i1 앞까지에서 회전축 각이 바뀐 이동들(도는 블록이 만든 이동 — 없으면 그다음 이동). 돌지 않고 값만 바꾸는 것(G92·G52)이 있으면 null */
function spinsOf(c: ComparePath, u: Steps, i0: number, i1: number, angles: Points, dirs: Points): number[] | null {
  const out: number[] = [];
  const t = c.turns;
  if (!t || !u.turn) return out;
  let [lo, hi] = [0, t.length / TURN_ROW];
  while (lo < hi) {
    const k = (lo + hi) >> 1;
    if (t[k * TURN_ROW]! <= u.last[i0]!) lo = k + 1;
    else hi = k;
  }
  const id = u.turn[i0]!;
  // 벡터(음수 번호)는 각과 견줄 수 없다: 벡터에서 각으로, 각에서 벡터로 바뀌면 돈 것으로 본다
  let code = id < 0 ? DIR : 0;
  const now = Array.from((code ? dirs : angles).xyz.subarray((code ? -1 - id : id) * 3, (code ? -1 - id : id) * 3 + 3));
  for (let q = lo * TURN_ROW; q < t.length && t[q]! <= u.first[i1]!; q += TURN_ROW) {
    if (t[q + 4] && t[q + 4] !== DIR) return null;
    let moved = t[q + 4] !== code;
    if (moved) now.fill((code = t[q + 4]!) ? NaN : 0);
    for (let k = 0; k < 3; k++) {
      const v = t[q + 1 + k]!;
      if (Number.isNaN(v) || Math.abs(v - now[k]!) <= (code ? DIR_TOL : 1e-9)) continue;
      now[k] = v;
      moved = true;
    }
    if (moved) out.push(t[q]!);
  }
  return out;
}

/**
 * 587차: 절삭 걸음 i0와 i1 사이의 급속을 공구가 선 자세마다 모은다. 자세의 열쇠:
 * - u: 똑바로 선 자리(적은 Z가 높이 — 585차)
 * - t + 각의 번호: 회전축을 돌려 세운 자리(faces.ts STAND_TURN — 테이블이 도는 기계로 본다). 같은 각이면 테이블이 똑같이 돌아 있어 적은 좌표가 같은 것이 곧 부품 위의 같은 자리다. 그 자세로 깎은
 *   앞뒤 절삭에서 회전축이 더 돌지 않은 데까지만
 * - d + 방향의 번호: 기울인 평면·벡터·끝점 제어로 공구 방향을 아는 자리(좌표가 부품의 것)
 * - 빈 글: 회전축과 함께 도는 이동, 방향이나 출발점을 모르는 이동
 */
function gapOf(c: ComparePath, u: Steps, i0: number, i1: number, tol: number, angles: Points, dirs: Points): Gap | null {
  const { flags: f, count: n, points } = c.moves;
  const mm = c.units === 'inch' ? 25.4 : 1;
  const TURNED = FLAG_TOOL_TILT | FLAG_OFF_WORK;
  const spin = spinsOf(c, u, i0, i1, angles, dirs);
  if (!spin) return null;
  const by = new Map<string, Reach>();
  const [last, next] = [u.last[i0]!, u.first[i1]!];
  let [home, far, loose] = [false, false, false];
  for (const m of spin) {
    if (m < next && isHigh(f, n, m) && isHigh(f, n, m + 1)) far = true;
    else loose = true;
  }
  /** 이동 x0 … x1의 자세와 공구가 선 쪽 */
  const stand = (x0: number, x1: number): [string, readonly number[]] => {
    const bits = f[x0]! & TURNED;
    for (let x = x0 + 1; x <= x1; x++) if ((f[x]! & TURNED) !== bits) return ['', UP];
    if (!bits) return ['u', UP];
    if (bits & FLAG_OFF_WORK) {
      const before = x1 < (spin[0] ?? Infinity);
      const x = before ? last : next;
      if (!u.turn || (!before && x0 <= spin[spin.length - 1]!) || (f[x]! & TURNED) !== bits) return ['', UP];
      const e = c.faces?.list[faceOf(c, x)];
      return e?.turn && !e.frame ? [`t${u.turn[before ? i0 : i1]}`, UP] : ['', UP];
    }
    const id = faceOf(c, x0);
    if (id <= 0 || faceOf(c, x1) !== id) return ['', UP];
    const { dir } = c.faces!.list[id]!;
    return [`d${dirs.id(dir[0]!, dir[1]!, dir[2]!)}`, dir];
  };
  const along = (up: readonly number[], p: ArrayLike<number>, o: number): number => p[o]! * up[0]! + p[o + 1]! * up[1]! + p[o + 2]! * up[2]!;
  let q = 0;
  for (let k = i0 + 1; k < i1; k++) {
    const [x0, x1, e] = [u.first[k]!, u.last[k]!, k * 6];
    while (q < spin.length && spin[q]! < x0) q++;
    const [key, up] = spin[q]! <= x1 ? ['', UP] : stand(x0, x1);
    const [h0, h1] = [isHigh(f, n, x0), isHigh(f, n, x1 + 1)];
    const [z0, z1] = [along(up, u.ends, e), along(up, u.ends, e + 3)];
    // 똑바로 선 자리에서는 X·Y만 본다(셈 오차 없이 585차와 같게)
    const aside = up === UP ? Math.hypot(u.ends[e + 3]! - u.ends[e]!, u.ends[e + 4]! - u.ends[e + 1]!) : Math.hypot(...[0, 1, 2].map((a) => u.ends[e + 3 + a]! - u.ends[e + a]! - (z1 - z0) * up[a]!));
    if (h0 || h1) home = true;
    if (h0 && h1 && aside > tol) far = true;
    if (!key) {
      // 평면을 끄고(G69) 회전축을 되돌리기 앞에 Z만 기계 원점 쪽으로 물러나는 것은 공구가 선 쪽으로 곧장 빠지는 것이다(테이블이 도는 기계의 공구는 늘 기계 Z로 선다)
      const away = !h0 && h1 && aside <= tol && x1 < (spin[0] ?? Infinity) && (f[x0]! & TURNED) === TURNED;
      if (!away && (!h0 || !h1 || (f[x0]! & TURNED) === FLAG_TOOL_TILT)) loose = true;
      continue;
    }
    let r = by.get(key);
    if (!r) by.set(key, (r = { low: Infinity, high: false, top: -Infinity }));
    // 적은 높이는 이동마다 본다: 걸음은 한 직선으로 이어진 급속(원점 쪽 → Z50 → Z2)을 하나로 묶는다
    for (let x = x0; x <= x1 + 1; x++) if (!isHigh(f, n, x)) r.top = Math.max(r.top, along(up, points, x * 3) * mm);
    if (aside <= tol) continue;
    const z = Math.min(z0, z1);
    if (z < r.low) (r.low = z), (r.high = z0 <= z1 ? h0 : h1);
  }
  const [a, b] = [stand(last, last), stand(next, next)];
  return { by, ends: [{ key: a[0], z: along(a[1], u.ends, i0 * 6 + 3) }, { key: b[0], z: along(b[1], u.ends, i1 * 6) }], home, far, spin, loose };
}

/** 587차: 같은 두 절삭 사이에서 y가 x보다 해롭지 않은가 — 자세마다 옆으로 움직이는 높이가 x보다 낮지 않다(정한 것: seamsOf) */
function calmer(x: Gap, y: Gap, tol: number): boolean {
  if (y.loose || x.ends.some((e, k) => e.key !== y.ends[k]!.key)) return false;
  for (const [key, r] of y.by) {
    const e = x.by.get(key);
    const at = x.ends[1]!.key === key ? x.ends[1] : x.ends[0]!.key === key ? x.ends[0] : undefined;
    // x가 가지 않은 자세
    if (!e && !at) return false;
    // 옆으로 움직이지 않거나, x도 추정 안전 높이로 건너간다
    if (r.low === Infinity || (r.high && x.far)) continue;
    if (!e || !at) return false;
    // x가 옆으로 움직이지 않으면(같은 X·Y에서 잇는다) y도 옆으로 움직이지 않아야 한다. 돌려 세운 자리는 공구를 세운 뒤에야 자세를 알아, 원점 쪽까지 물러났으면 적은 높이로 본다
    const up = (e.high || (key !== 'u' && e.low === Infinity && x.home)) && e.top > at.z + tol;
    const floor = up ? Math.min(e.low, e.top) : e.low;
    if (floor === Infinity || r.low < floor - tol) return false;
  }
  return true;
}

/**
 * 587차: ends[0]에서 ends[1]로 가며 거친 각들(x)에서 몇을 덜어 낸 것이 y인가. y가 돌지 않았거나, 축 하나만 돌 때만(y가 지난 각은 x도 모두 지났다) — 두 축이 돌면 곧장 가는 길은 거쳐 가는 길과 다르다
 */
function fewer(ends: readonly number[], x: string, y: string, { xyz }: Points): boolean {
  if (x.includes('G') || y.includes('G')) return false;
  if (!y && ends[0] === ends[1]) return true;
  const [p, q] = [viaWords(x).map(Number), viaWords(y).map(Number)];
  const all = [...ends, ...p];
  if (all.some((v) => v < 0) || [0, 1, 2].filter((k) => all.some((v) => Math.abs(xyz[v * 3 + k]! - xyz[all[0]! * 3 + k]!) > TURN_TOL)).length > 1) return false;
  let k = 0;
  for (const v of p) if (v === q[k]) k++;
  return k === q.length;
}

/**
 * 587차 선반: 절삭 걸음 i0와 i1 사이의 급속마다 [공구와 길, 낮은 쪽, 높은 쪽]과, 공구를 바꾼 자리들. 한 축으로만 움직인 급속은 그 줄 위의 어디서 어디까지인지, 비스듬한 급속은
 * 시작점과 끝점(기계는 비스듬한 급속을 곧게 가지 않을 수 있어 앞뒤가 같은 것만 같은 길이다)
 */
function trailOf(c: ComparePath, u: Steps, i0: number, i1: number, tol: number, points: Points): { ways: [string, number, number][]; swaps: string[] } {
  const names = new Map(c.tools.map((t) => [t.number, toolKey(t)]));
  const tool = (k: number): string => names.get(c.moves.tool[u.first[k]!]!) ?? '';
  const ways: [string, number, number][] = [];
  const swaps: string[] = [];
  for (let k = i0 + 1; k <= i1; k++) {
    const [a, b] = [u.ends.subarray(k * 6, k * 6 + 3), u.ends.subarray(k * 6 + 3, k * 6 + 6)];
    const from = points.id(a[0]!, a[1]!, a[2]!);
    if (tool(k) !== tool(k - 1)) swaps.push(`${tool(k)} ${from}`);
    if (k === i1) break;
    const axes = [0, 1, 2].filter((q) => Math.abs(a[q]! - b[q]!) > tol);
    const q = axes[0]!;
    if (axes.length > 1) ways.push([`${tool(k)} ${from} ${points.id(b[0]!, b[1]!, b[2]!)}`, 0, 0]);
    else if (axes.length) ways.push([`${tool(k)} ${'XYZ'[q]}${points.id(...([0, 1, 2].map((v) => (v === q ? 0 : a[v]!)) as [number, number, number]))}`, Math.min(a[q]!, b[q]!), Math.max(a[q]!, b[q]!)]);
  }
  return { ways, swaps };
}
/** 587차 선반: y의 급속이 모두 x도 지난 길이고 공구도 같은 자리에서 바꾸는가 — 그러면 x가 돌아온 길을 덜어 낸 것뿐이다 */
function within(x: ReturnType<typeof trailOf>, y: ReturnType<typeof trailOf>, tol: number): boolean {
  const swaps = new Set(x.swaps);
  if (y.swaps.some((v) => !swaps.has(v))) return false;
  const lanes = new Map<string, number[][]>();
  for (const [key, lo, hi] of [...x.ways].sort((a, b) => a[1] - b[1])) {
    const l = lanes.get(key);
    const e = l?.[l.length - 1];
    if (!l) lanes.set(key, [[lo, hi]]);
    else if (lo <= e![1]! + tol) e![1] = Math.max(e![1]!, hi);
    else l.push([lo, hi]);
  }
  return y.ways.every(([key, lo, hi]) => {
    const l = lanes.get(key) ?? [];
    let [p, q] = [0, l.length];
    while (p < q) {
      const k = (p + q) >> 1;
      if (l[k]![0]! <= lo + tol) p = k + 1;
      else q = k;
    }
    return p > 0 && hi <= l[p - 1]![1]! + tol;
  });
}

/**
 * 585차: 차례로 이은 프로그램들(p)의 이은 자리마다, 앞뒤 절삭은 둘 다 저쪽(q)과 짝인데 그 사이의 급속이 다른 것 가운데 분명히 해롭지 않은 것: [p 걸음 i0, i1, q 걸음 j0, j1].
 * 나눈 프로그램은 저마다 끝에서 물러나고 처음에 다시 내려오므로(G28 · G0 Z50 · X·Y로 비키기), 합치면서 그 되풀이를 덜어도 가공은 같다. 다만 덜다가 낮은 높이로 건너가게 되면 부딪칠 수 있어
 * 저쪽이 옆으로 움직이는 높이가 이쪽보다 낮으면 보통 차이로 둔다(정한 것):
 * - 이쪽도 보통 높이로 건너가면 그 높이보다 낮지 않아야 한다
 * - 이쪽이 기계 원점 쪽으로 물러나 건너가면(추정 안전 높이) 이은 자리에 적은 가장 높은 Z까지는 된다. 그 Z가 다음 절삭을 시작하는 높이보다 높을 때만(접근 높이가 따로 없으면 그 원점 높이여야 한다)
 * 586차: 저쪽도 차례로 이은 것이면 한쪽만 덜어 낸 것이 아니다 — 어느 쪽도 다른 쪽보다 낮지 않아야 한다. 같은 자리에서 프로그램이 바뀌면 두 번 부르는 가운데 앞에서만(turn 0) 적는다
 * 587차: 회전축을 돌려 세운 자리와 기울인 평면도 본다 — 공구가 선 자세가 같은 동안끼리 그 자세의 높이로(gapOf). 저쪽의 회전축은 추정 안전 높이에서만 돌아야 하고, 자세를 모르는 급속이 저쪽에
 * 있으면 보통 차이다. 저쪽이 회전축을 돌리지 않고 이은 것이면 이쪽이 그 사이에 돌렸다가 돌아온 것도 세지 않는다. 선반은 높이가 없어(안쪽·앞쪽·바깥쪽 어디로도 물러난다) 저쪽의 급속이 모두 이쪽도
 * 지난 길일 때만(trailOf)
 */
function seamsOf([p, q]: readonly [ComparePath, ComparePath], [s, t]: readonly [Steps, Steps], match: Int32Array, tol: number, turn: 0 | 1, angles: Points, dirs: Points, words: readonly string[]): number[][] {
  const out: number[][] = [];
  if (!p.seams || !p.lathe !== !q.lathe) return out;
  const spots = new Points(tol);
  let i = 0;
  let w = 0;
  let last = -1;
  for (const seam of p.seams) {
    while (i < s.n && s.first[i]! < seam) i++;
    let [i0, i1] = [i - 1, i];
    while (i0 >= 0 && !s.cut[i0]) i0--;
    while (i1 < s.n && !s.cut[i1]) i1++;
    // 절삭이 없는 프로그램이 끼면 같은 자리를 두 번 만난다
    if (i0 < 0 || i1 >= s.n || i0 === last) continue;
    last = i0;
    const [j0, j1] = [match[i0]!, match[i1]!];
    if (j0 < 0 || j1 <= j0) continue;
    let cut = false;
    for (let j = j0 + 1; j < j1; j++) if (t.cut[j]) cut = true;
    if (cut || (s.turn && (s.turn[i0] !== t.turn![j0] || s.turn[i1] !== t.turn![j1]))) continue;
    // 거친 각은 마지막 절삭이면 그 뒤의 것까지 들어 있다
    const via = !!s.via && s.via[i1] !== t.via![j1] && i1 < s.n - 1 && j1 < t.n - 1 && i1 > i0 + 1 && j1 > j0 + 1;
    let same = i1 - i0 === j1 - j0;
    for (let k = 1; same && k < i1 - i0; k++) same = match[i0 + k] === j0 + k;
    if (same && !via) continue;
    const [own, other] = [gapOf(p, s, i0, i1, tol, angles, dirs), gapOf(q, t, j0, j1, tol, angles, dirs)];
    if (!own || !other) continue;
    const both = !!q.seams;
    if (p.lathe) {
      if (own.spin.length || other.spin.length || [own, other].some((g) => g.loose || g.ends.some((e) => e.key !== 'u') || [...g.by.keys()].some((k) => k !== 'u'))) continue;
      const [x, y] = [trailOf(p, s, i0, i1, tol, spots), trailOf(q, t, j0, j1, tol, spots)];
      if (!within(x, y, tol) || (both && !within(y, x, tol))) continue;
    } else if (!calmer(own, other, tol) || (both && !calmer(other, own, tol))) continue;
    if (both) {
      // 짝은 양쪽의 차례대로라 저쪽의 이은 자리도 앞으로만 간다
      while (q.seams![w]! <= t.first[j0]!) w++;
      if (turn && q.seams![w]! <= t.first[j1]!) continue;
    }
    const ends = via ? [s.turn![i0]!, s.turn![i1]!] : [];
    const [v, r] = via ? [words[s.via![i1]!]!, words[t.via![j1]!]!] : ['', ''];
    if (via && (fewer(ends, v, r, angles) || (both && fewer(ends, r, v, angles)))) t.via![j1] = s.via![i1]!;
    else if (same) continue;
    out.push([i0 + 1, i1, j0 + 1, j1]);
  }
  return out;
}

/** 두 프로그램을 견준다. 나눠 돌리는 제너레이터 — 다 돌면 결과 */
export function* comparePaths(pa: ComparePath, pb: ComparePath): Generator<void, PathCompare> {
  const tol = pa.units === pb.units ? POINT_TOL : MIXED_TOL;
  const arcTol = Math.max(ARC_TOL, tol);
  // 추정 안전 높이는 둘 가운데 높은 것으로 — 낮은 것으로 맞추면 다른 쪽에서 적은 Z가 그보다 높을 수 있다(한쪽에라도 없으면 그대로 둔다)
  const [za, zb] = [yield* safeZ(pa), yield* safeZ(pb)];
  const high = Math.max(za, zb);
  const lift = (z: number): [number, number] | undefined => (Number.isNaN(high) ? undefined : [z, high]);
  const a = yield* pathSteps(pa, lift(za));
  const b = yield* pathSteps(pb, lift(zb));
  const points = new Points(tol);
  const mids = new Points(arcTol);
  const keys = new Keys();
  const names = new Map<string, number>();
  const row = new Int32Array(7);
  const q = [0, 0, 0];
  const number = function* (p: ComparePath, s: Steps): Generator<void, Int32Array> {
    const byTool = new Map<number, number>();
    for (const t of p.tools) {
      const k = toolKey(t);
      if (!names.has(k)) names.set(k, names.size);
      byTool.set(t.number, names.get(k)!);
    }
    const out = new Int32Array(s.n);
    for (let i = 0; i < s.n; i++) {
      if (!(i % CHUNK)) yield;
      const o = i * 6;
      row[0] = (byTool.get(p.moves.tool[s.first[i]!]!) ?? -1) * 2 + s.cut[i]!;
      row[1] = points.id(s.ends[o]!, s.ends[o + 1]!, s.ends[o + 2]!);
      row[2] = points.id(s.ends[o + 3]!, s.ends[o + 4]!, s.ends[o + 5]!);
      row[3] = row[4] = -1;
      row[5] = row[6] = 0;
      if (s.arc[i]! >= 0) {
        const g = s.arc[i]! * ARC_ROW;
        arcAt(s.ends, o, s.arcs, g, 0.5, q);
        row[3] = mids.id(q[0]!, q[1]!, q[2]!);
        arcAt(s.ends, o, s.arcs, g, 0.25, q);
        row[4] = mids.id(q[0]!, q[1]!, q[2]!);
      }
      out[i] = keys.id(row);
    }
    return out;
  };
  const angles = new Points(TURN_TOL);
  const dirs = new Points(DIR_TOL);
  const via = [''];
  let axes = 0;
  if (pa.turns || pb.turns) {
    const ids = new Map([['', 0]]);
    for (const [p, s] of [[pa, a], [pb, b]] as const) {
      yield* turnsOf(p, s, angles, dirs, via, ids);
      const t = p.turns;
      for (let q = 0; t && q < t.length; q += TURN_ROW) for (let k = 0; k < 3; k++) if (t[q + 4] !== DIR && !Number.isNaN(t[q + 1 + k]!)) axes |= 1 << k;
    }
  }
  const ka = yield* number(pa, a);
  const kb = yield* number(pb, b);
  const match = new Int32Array(a.n).fill(-1);
  yield* align(ka, kb, keys.n, match);

  const back = new Int32Array(b.n).fill(-1);
  for (let i = 0; i < a.n; i++) if (match[i]! >= 0) back[match[i]!] = i;
  // 견준 뒤에는 연 문서의 높이로 되돌린다(덧그리는 길이 문서의 길과 같은 높이에 있게)
  if (high > za)
    for (const s of [a, b])
      for (let i = 2; i < s.n * 6; i += 3) {
        if (!((i - 2) % (CHUNK * 3))) yield;
        if (s.ends[i] === high) s.ends[i] = za;
      }
  const seams = [...seamsOf([pa, pb], [a, b], match, tol, 0, angles, dirs, via), ...seamsOf([pb, pa], [b, a], back, tol, 1, angles, dirs, via).map((r) => [r[2]!, r[3]!, r[0]!, r[1]!])];
  const calm = [new Uint8Array(a.n), new Uint8Array(b.n)] as const;
  for (const r of seams) {
    calm[0].fill(1, r[0], r[1]);
    calm[1].fill(1, r[2], r[3]);
  }
  // 남은 것끼리 한 번 더: 같은 길인데 차례만 다른 이동
  const again = new Int32Array(a.n).fill(-1);
  yield* align(
    ka,
    kb,
    keys.n,
    again,
    seats(a.n, (i) => match[i]! < 0 && !calm[0][i]),
    seats(b.n, (j) => back[j]! < 0 && !calm[1][j]),
  );
  const stateA = new Uint8Array(a.n);
  const stateB = new Uint8Array(b.n).fill(ONLY);
  for (let i = 0; i < a.n; i++) {
    if (match[i]! >= 0) stateB[match[i]!] = SAME;
    else if (again[i]! >= 0) stateA[i] = stateB[again[i]!] = MOVED;
    else stateA[i] = calm[0][i] ? SAME : ONLY;
  }
  for (let j = 0; j < b.n; j++) if (calm[1][j]) stateB[j] = SAME;
  yield;

  const res: PathCompare = { a, b, stateA, stateB, count: 0, places: new Int32Array(PLACE_ROW * 64), removed: 0, added: 0, moved: 0, changed: 0, removedLength: 0, addedLength: 0, seams: seams.flat(), tools: toolDiffs(pa, pb), tol, angles, dirs, via, axes };
  const add = (r: readonly number[]): number => {
    const at = res.count++ * PLACE_ROW;
    if (at + PLACE_ROW > res.places.length) {
      const g = new Int32Array(res.places.length * 2);
      g.set(res.places);
      res.places = g;
    }
    res.places.set(r, at);
    return at;
  };
  const diff = attributes(pa, pb);
  const hit: [number, number, number] = [0, -1, -1];

  /** 짝이 없는 자리 하나(A [i0, i1) · B [j0, j1)): 공구마다 나눠 적고, 차례만 다른 토막은 따로 */
  const hunk = (i0: number, i1: number, j0: number, j1: number): void => {
    const runs = (s: Steps, p: ComparePath, st: Uint8Array, from: number, to: number): [string, number, number, number][] => {
      const list: [string, number, number, number][] = [];
      let was = NaN;
      for (let i = from; i < to; i++) {
        const t = p.moves.tool[s.first[i]!]!;
        if (t !== was) {
          const tool = p.tools.find((o) => o.number === t);
          list.push([tool ? toolKey(tool) : `T${t}`, i, i, 0]);
          was = t;
        }
        const r = list[list.length - 1]!;
        r[2] = i + 1;
        if (st[i] === ONLY) r[3]++;
      }
      return list;
    };
    const ra = runs(a, pa, stateA, i0, i1);
    const rb = runs(b, pb, stateB, j0, j1);
    const lastB = new Map(rb.map((r, k) => [r[0], k]));
    let x = 0;
    let y = 0;
    while (x < ra.length || y < rb.length) {
      const p = ra[x];
      const r = rb[y];
      const both = p && r && p[0] === r[0];
      const useA = both || (p && !(r && (lastB.get(p[0]) ?? -1) >= y));
      const useB = both || !useA;
      const at = [useA ? p![1] : x < ra.length ? ra[x]![1] : i1, useA ? p![2] : x < ra.length ? ra[x]![1] : i1, useB ? r![1] : y < rb.length ? rb[y]![1] : j1, useB ? r![2] : y < rb.length ? rb[y]![1] : j1];
      const na = useA ? p![3] : 0;
      const nb = useB ? r![3] : 0;
      if (na || nb) add([ONLY, at[0]!, at[1]!, at[2]!, at[3]!, na, nb, 0, -1, -1]);
      if (useA) {
        for (let i = p![1]; i < p![2]; ) {
          if (stateA[i] !== MOVED) {
            i++;
            continue;
          }
          const from = i;
          const to = again[i]!;
          const v: [number, number, number] = [0, -1, -1];
          while (i < p![2] && stateA[i] === MOVED && again[i] === to + i - from) {
            diff(a, i, b, again[i]!, hit);
            if (hit[0]) {
              if (!v[0]) (v[1] = hit[1]), (v[2] = hit[2]);
              v[0] |= hit[0];
            }
            i++;
          }
          add([MOVED, from, i, to, to + i - from, i - from, i - from, ...v]);
        }
        x++;
      }
      if (useB) y++;
    }
  };

  let j = 0;
  /** 이어지는 값 차이의 자리(places 자리)와 그 꼴 */
  let open = -1;
  let sign = '';
  let turned = '';
  for (let i = 0; i <= a.n; ) {
    if (!(i % CHUNK)) yield;
    const i0 = i;
    while (i < a.n && match[i]! < 0) i++;
    const to = i < a.n ? match[i]! : b.n;
    if (i > i0 || to > j) {
      hunk(i0, i, j, to);
      open = -1;
    }
    if (i >= a.n) break;
    j = to + 1;
    if (diff(a, i, b, to, hit)) {
      stateA[i] = stateB[to] = CHANGED;
      res.changed++;
      // 각이 이동마다 바뀌는 자리(동시 가공)는 각의 값이 달라도 한 자리로 묶는다
      if (hit[0] & DIFF_TURN && !(open >= 0 && res.places[open + 2] === i && (a.turn![i] !== a.turn![i - 1] || b.turn![to] !== b.turn![to - 1]))) turned = `${a.turn![i]}|${b.turn![to]}|${a.via![i]}|${b.via![to]}`;
      const s = signature(pa, pb, hit) + (hit[0] & DIFF_TURN ? turned : '');
      if (open >= 0 && s === sign) {
        res.places[open + 2] = i + 1;
        res.places[open + 4] = to + 1;
        res.places[open + 5]!++;
        res.places[open + 6]!++;
      } else {
        open = add([CHANGED, i, i + 1, to, to + 1, 1, 1, ...hit]);
        sign = s;
      }
    } else if (a.cut[i]) open = -1;
    i++;
  }
  for (let i = 0; i < a.n; i++) {
    if (stateA[i] === ONLY) {
      res.removed++;
      res.removedLength += a.length[i]!;
    } else if (stateA[i] === MOVED) res.moved++;
  }
  for (let i = 0; i < b.n; i++)
    if (stateB[i] === ONLY) {
      res.added++;
      res.addedLength += b.length[i]!;
    }
  return res;
}

/** 이동마다의 값(이송·회전수·보정·냉각·작업 좌표계). NcMoves가 이 꼴이다 */
export type MoveValues = Pick<ComparePath['moves'], 'feed' | 'spindle' | 'flags' | 'hNum' | 'dNum' | 'wcs'>;
type Written = Pick<ComparePath, 'kind' | 'dialect' | 'units'>;

/** 두 글의 이동 x·y의 값이 어디가 다른가(DIFF_* 비트). H·D·작업 좌표계의 번호는 방언이 같을 때만 */
export function valueBits(pa: Written, ma: MoveValues, pb: Written, mb: MoveValues): (x: number, y: number) => number {
  const fa = pa.units === 'inch' ? 25.4 : 1;
  const fb = pb.units === 'inch' ? 25.4 : 1;
  const numbers = pa.kind === pb.kind && pa.dialect === pb.dialect;
  // 이송·회전수는 float32 — 인치 이송을 mm로 바꾼 값의 끝자리까지. 적지 않은 값(NaN)끼리는 같다
  const near = (x: number, y: number): boolean => Object.is(x, y) || Math.abs(x - y) <= 1e-6 * Math.max(Math.abs(x), Math.abs(y));
  const MODE = FLAG_INVERSE_TIME | FLAG_PER_REV;
  return (x, y) => {
    const u = ma.flags[x]!;
    const v = mb.flags[y]!;
    let r = 0;
    const inv = u & FLAG_INVERSE_TIME;
    if ((u ^ v) & MODE || !near(ma.feed[x]! * (inv ? 1 : fa), mb.feed[y]! * (inv ? 1 : fb))) r |= DIFF_FEED;
    if (!near(ma.spindle[x]!, mb.spindle[y]!)) r |= DIFF_SPINDLE;
    if ((u ^ v) & (FLAG_COMP_LEFT | FLAG_COMP_RIGHT) || (numbers && u & (FLAG_COMP_LEFT | FLAG_COMP_RIGHT) && ma.dNum[x] !== mb.dNum[y])) r |= DIFF_COMP;
    if (numbers && ((u ^ v) & FLAG_TOOL_LENGTH || (u & FLAG_TOOL_LENGTH && ma.hNum[x] !== mb.hNum[y]))) r |= DIFF_LENGTH;
    if ((u ^ v) & FLAG_COOLANT) r |= DIFF_COOLANT;
    // 255 = 기계 좌표(G53)로 간 이동
    if (numbers && ma.wcs[x] !== mb.wcs[y] && ma.wcs[x] !== 255 && mb.wcs[y] !== 255) r |= DIFF_WCS;
    return r;
  };
}
/** 이동 x가 걸음에서 차지하는 길이(움직이지 않으면 0) */
export const moveLength = (p: ComparePath, x: number): number => {
  const m = p.moves;
  if (m.kind[x] === MOVE_ARC && m.arc[x]! >= 0) return Math.abs(p.arcs.sweep[m.arc[x]!]!);
  return Math.hypot(m.points[x * 3 + 3]! - m.points[x * 3]!, m.points[x * 3 + 4]! - m.points[x * 3 + 1]!, m.points[x * 3 + 5]! - m.points[x * 3 + 2]!);
};

/**
 * 같은 길을 지나는 두 걸음의 값 견주기(절삭만 — 급속은 이송이 없다). 한 걸음에 이동이 여럿이면(한 직선을 나눠 적음) 같은 자리의 이동끼리 견준다.
 * H·D 번호는 방언이 같을 때만(다른 방언이면 같은 값도 다른 번호로 적는다). 다르면 out = [비트, 처음 다른 이동 A, B]
 */
function attributes(pa: ComparePath, pb: ComparePath): (a: Steps, i: number, b: Steps, j: number, out: [number, number, number]) => number {
  const bits = valueBits(pa, pa.moves, pb, pb.moves);
  const len = moveLength;
  return (a, i, b, j, out) => {
    // 회전축 각은 절삭 걸음과 두 프로그램의 마지막 걸음에서(급속은 도는 차례만 다를 수 있다)
    const turn = a.turn && (a.cut[i] || (i === a.n - 1 && j === b.n - 1)) && (a.turn[i] !== b.turn![j] || a.via![i] !== b.via![j]) ? DIFF_TURN : 0;
    out[0] = turn;
    out[1] = a.first[i]!;
    out[2] = b.first[j]!;
    if (!a.cut[i]) return turn;
    const x1 = a.last[i]!;
    const y1 = b.last[j]!;
    let x = a.first[i]!;
    let y = b.first[j]!;
    if (x === x1 && y === y1) {
      return (out[0] |= bits(x, y));
    }
    let ta = 0;
    let tb = 0;
    for (let k = x; k <= x1; k++) ta += len(pa, k);
    for (let k = y; k <= y1; k++) tb += len(pb, k);
    // 걸음 안 자리(0…1)로 두 이동을 나란히
    let ea = len(pa, x) / ta;
    let eb = len(pb, y) / tb;
    let at = 0;
    for (;;) {
      const to = Math.min(ea, eb);
      if (to - at > 1e-9) {
        const r = bits(x, y);
        if (r && out[0] === turn) (out[1] = x), (out[2] = y);
        out[0] |= r;
        at = to;
      }
      if (ea <= eb + 1e-12 && x < x1) ea += len(pa, ++x) / ta;
      else if (y < y1) eb += len(pb, ++y) / tb;
      else if (x < x1) ea += len(pa, ++x) / ta;
      else return out[0];
    }
  };
}

/** 이어진 값 차이를 한 자리로 묶는 꼴: 같은 값에서 같은 값으로 바뀐 것(주속 일정(G96)의 회전수는 이동마다 다르므로 값은 빼고) */
function signature(pa: ComparePath, pb: ComparePath, [bits, x, y]: readonly number[]): string {
  const of = (m: ComparePath['moves'], i: number): string =>
    [
      m.tool[i],
      bits! & DIFF_FEED ? m.feed[i] : '',
      bits! & DIFF_SPINDLE ? (m.modal[i]! & MODAL_CSS ? 'css' : m.spindle[i]) : '',
      bits! & DIFF_COMP ? `${m.flags[i]! & 3}|${m.dNum[i]}` : '',
      bits! & DIFF_LENGTH ? `${m.flags[i]! & FLAG_TOOL_LENGTH}|${m.hNum[i]}` : '',
      bits! & DIFF_COOLANT ? m.flags[i]! & FLAG_COOLANT : '',
      bits! & DIFF_WCS ? m.wcs[i] : '',
    ].join(',');
  return `${bits};${of(pa.moves, x!)};${of(pb.moves, y!)}`;
}

/** 공구 표의 차이(번호 차례 — 연 문서의 것 먼저) */
function toolDiffs(pa: ComparePath, pb: ComparePath): ToolDiff[] {
  const fa = pa.units === 'inch' ? 25.4 : 1;
  const fb = pb.units === 'inch' ? 25.4 : 1;
  const other = new Map(pb.tools.map((t) => [toolKey(t), t]));
  const near = (x: number | undefined, y: number | undefined, tol: number): boolean => (x === undefined || y === undefined ? x === y : Math.abs(x * fa - y * fb) <= tol);
  const out: ToolDiff[] = [];
  for (const t of pa.tools) {
    const u = other.get(toolKey(t));
    other.delete(toolKey(t));
    if (!u) {
      if (t.moveCount) out.push({ a: t });
      continue;
    }
    const long = 1e-6 * Math.max(t.feedLength * fa, u.feedLength * fb) + 0.01;
    const box = [0, 1, 2].every((k) => near(t.cutMin?.[k], u.cutMin?.[k], 0.002) && near(t.cutMax?.[k], u.cutMax?.[k], 0.002));
    // 이름은 주석에서 읽은 것이라 보지 않는다(주석만 다른 글은 같다)
    if (!near(t.diameter, u.diameter, 0.002) || !near(t.feedLength, u.feedLength, long) || !box) out.push({ a: t, b: u });
  }
  for (const u of other.values()) if (u.moveCount) out.push({ b: u });
  return out;
}

/** 견줄 때 글이 같은지(줄 번호·빈칸·주석·소수점 꼴·낱말 차례는 보지 않는다). 부르기의 괄호(CYCLE800(…))는 주석이 아니다 */
export function plainLine(text: string): string {
  const t = text.toUpperCase().replace(/;.*$/, '').replace(/([A-Z_]{2,}\d*)?\([^)]*\)/g, (m, call?: string) => (call ? m : '')).replace(/^\s*\/?\s*N?\d+(?=\s|[A-Z])/, '');
  return (t.match(/[A-Z_"$#]+[^A-Z_"$#]*/g) ?? []).map((w) => w.replace(/\s+/g, '').replace(/\+?(-?)(\d*\.\d*|\d+)/g, (m, s: string, n: string) => (n === '.' ? m : (Number(n) ? s : '') + Number(n)))).sort().join(' ').trim();
}

/** 해석이 「회전축은 무시함」이라고 알린 줄은 각을 따로 견주므로 뺀다 */
const TURN_NOTE = '회전축(A·B·C)은 무시함';
/**
 * 585차: 나눈 프로그램이 머리와 꼬리마다 되풀이하는 것에 대한 알림(`G28`의 추정 높이, 원점 값을 모르는 `G55`) — 길과 좌표계 번호로 따로 견주므로,
 * 저쪽에도 같은 알림이 있으면 줄 수는 보지 않는다. 읽지 못한 부르기 같은 그 밖의 알림은 이은 것끼리도 줄마다 센다
 */
const HEAD_NOTE = /기계 좌표 쪽 이동 — 작업 원점의 기계 위치를 몰라|오프셋 값을 몰라/;
/** 577차: LN 줄은 끝점·공구 방향을 따로 견주므로 남은 법선(NX NY NZ)만 글로 견준다 */
const LN_LINE = /^\s*\d*\s*LN\b/i;
const normals = (t: string): string => (t.match(/\bN[XYZ]\s*[-+\dQ.]+/gi) ?? []).join(' ');

/**
 * 576차: 그리지 않거나 어림했다고 해석이 알린 줄 가운데 한쪽에만 있는 것(plainLine으로 견주어, 같은 글이 여러 줄이면 줄 수까지). 길에 들지 않아 「같음」으로 보이던 차이다.
 * chained = 한쪽이라도 차례로 이은 프로그램들인가(HEAD_NOTE). line(side, l) = 그 줄의 글. 줄이 없는 알림(파일 전체에 대한 것)은 보지 않는다. 알린 줄 수 w에 대해 O(w)
 */
export function* unreadLines(warn: readonly [readonly NcWarningItem[], readonly NcWarningItem[]], line: (side: 0 | 1, l: number) => string, chained = false): Generator<void, [number[], number[]]> {
  const known = warn.map((l) => new Set(chained ? l.map((w) => w.text) : []));
  const count = new Map<string, number>();
  const texts: [number, string][][] = [[], []];
  let n = 0;
  for (const side of [0, 1] as const) {
    const lines = new Set<number>();
    for (const w of warn[side]) if (w.text !== TURN_NOTE && !(known[1 - side]!.has(w.text) && HEAD_NOTE.test(w.text))) for (const l of w.lines) lines.add(l);
    for (const l of [...lines].sort((x, y) => x - y)) {
      if (!(++n % 1024)) yield;
      const s = line(side, l);
      const t = LN_LINE.test(s) ? `LN ${plainLine(normals(s))}` : plainLine(s);
      texts[side]!.push([l, t]);
      count.set(t, (count.get(t) ?? 0) + (side ? -1 : 1));
    }
  }
  // 한쪽에 k개 더 많으면 그쪽의 마지막 k줄
  const only = (side: 0 | 1): number[] => {
    const out: number[] = [];
    for (const [l, t] of texts[side]!.reverse()) {
      const k = (count.get(t) ?? 0) * (side ? -1 : 1);
      if (k <= 0) continue;
      count.set(t, (k - 1) * (side ? -1 : 1));
      out.push(l);
    }
    return out.reverse();
  };
  return [only(0), only(1)];
}

/** 글이 같은데 길이 다른 까닭: 시작점만 다름 · 시작점이 달라진 만큼 끝점도 · 끝점이 다름(앞에서 정한 값) */
export const WHY_START = 1;
export const WHY_CARRY = 2;
export const WHY_MODE = 3;

/** 축 낱말(증분 IX · Siemens X=IC(…)) */
const AXIS_WORD = [/(?:^|[^A-Z])(I?)X(?:\s*=\s*(IC)\()?/i, /(?:^|[^A-Z])(I?)Y(?:\s*=\s*(IC)\()?/i, /(?:^|[^A-Z])(I?)Z(?:\s*=\s*(IC)\()?/i];

/**
 * 576차: 글이 같은 두 줄의 끝점(시작 xyz·끝 xyz, mm)이 다른 까닭(같으면 0). 끝점이 다른 축이 모두 줄에 적지 않은 축이거나 증분(inc = 두 줄 모두 G91, 낱말로는 IX·X=IC())으로
 * 시작점만큼 옮겨진 축이면 앞 줄에서 온 것이고, 그 밖은 앞에서 정한 값(좌표계·G90/G91·평면 …)이다 — 절대 좌표로 적은 축은 앞 줄이 달라도 같은 자리로 간다
 */
export function whyMoved(a: readonly number[], b: readonly number[], tol: number, text: string, inc = false): number {
  const d = a.map((v, k) => b[k]! - v);
  const far = (k: number): boolean => Math.abs(d[k]!) > tol;
  const start = far(0) || far(1) || far(2);
  if (!far(3) && !far(4) && !far(5)) return start ? WHY_START : 0;
  if (!start) return WHY_MODE;
  const from = [0, 1, 2].every((k) => {
    if (!far(k + 3)) return true;
    const w = AXIS_WORD[k]!.exec(text.replace(/;.*$/, ''));
    return !w || ((inc || !!w[1] || !!w[2]) && Math.abs(d[k + 3]! - d[k]!) <= 2 * tol);
  });
  return from ? WHY_CARRY : WHY_MODE;
}

/** 걸음의 선분(그리기)을 out에 이어 적는다 — 호는 각도 5도보다 잘게(큰 호는 벌어짐 0.02 mm 안) */
export function stepLine(s: Steps, i: number, out: number[], scale = 1, origin: readonly number[] = [0, 0, 0]): void {
  const o = i * 6;
  const put = (x: number, y: number, z: number): void => void out.push(x * scale - origin[0]!, y * scale - origin[1]!, z * scale - origin[2]!);
  const e = s.ends;
  if (s.arc[i]! < 0) {
    put(e[o]!, e[o + 1]!, e[o + 2]!);
    put(e[o + 3]!, e[o + 4]!, e[o + 5]!);
    return;
  }
  const g = s.arc[i]! * ARC_ROW;
  const q = [0, 0, 0];
  const r = arcAt(e, o, s.arcs, g, 0, q);
  const step = Math.min(Math.PI / 36, r > 0.02 ? 2 * Math.acos(1 - 0.02 / r) : Math.PI / 36);
  const n = Math.max(1, Math.ceil(Math.abs(s.arcs[g + 6]!) / step));
  for (let k = 1; k <= n; k++) {
    put(q[0]!, q[1]!, q[2]!);
    if (k < n) arcAt(e, o, s.arcs, g, k / n, q);
    else (q[0] = e[o + 3]!), (q[1] = e[o + 4]!), (q[2] = e[o + 5]!);
    put(q[0]!, q[1]!, q[2]!);
  }
}

/** 제너레이터를 끝까지(시험·작은 입력) */
export function runAll<T>(g: Generator<void, T>): T {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}
