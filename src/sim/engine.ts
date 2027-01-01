/**
 * 깎기 시뮬레이션 엔진: NC 이동 목록(구조 배열)을 차례로 높이 지도에 내린다. 재생 막대와 맞물려 점진적으로 나아가고,
 * 되감으면 가장 가까운 저장점(높이 지도 사본)에서 다시 계산한다.
 *
 * - 자리(SimPosition) = 이동 [0, move)를 다 하고 move번 이동을 frac만큼 한 상태. 높이는 "더 낮은 쪽"만 남기므로(min) 같은 이동을
 *   다시 내려도 결과가 같다 — 앞으로 가는 것은 남은 조각만 내리면 된다.
 * - 직선·급속·드릴 이동은 선분 하나, 원호·나선은 현의 처짐이 chordTol 안인 선분들로 나눈다.
 * - 기계 좌표 쪽 추정 이동(FLAG_MACHINE_EST — 높이를 모르는 이동)은 내리지 않는다. 645차: 거기서 내려온 급속은 끝점만 본다(landing).
 * - 646차: 첫 이동 앞의 급속(entry)도 어디서 오는지 몰라 이동이 되지 않는다. 온 자리만 보아 소재 안이면 이동 -1의 사건으로 남긴다.
 * - 영역 이동(SIM_MOVE_REGION — 판재의 홈·포켓처럼 파일이 모양을 정한 가공)은 공구 없이 그 영역을 바닥 높이로 한 번에 내린다(이동의 일부만
 *   해도 다 한 것으로 본다).
 * - 급속 이동이 소재를 깎으면(rapidTol보다 깊게) 그 이동을 사건으로 남긴다(마디도 표시해 빨갛게 그린다).
 * - 576차: 치수를 적은 공구의 자루·홀더가 그 순간의 남은 소재에 닿는 이동을 hits에 남긴다(grid.ts touchSegment). 몸통의 반지름은 칸 하나만큼 줄여 본다 —
 *   원호를 나눈 선분이 층마다 칸의 1/4까지 달라, 닿지 않는 벽을 닿았다고 할 수 있어서다. 공구마다 이동마다 드는 일은 깎기와 같은 꼴
 *   (몸통이 쓸고 간 넓이 ÷ 칸 넓이)이고, 몸통 아랫면이 소재 윗면보다 높은 이동과 이미 그보다 낮게 깎인 덩어리는 보지 않는다. 치수가 없으면 셈이 전과 같다.
 * - 611차: 다른 면에서도 깎는 프로그램이면 그 두 닿음을 그때까지 모든 면에서 깎인 소재로 다시 잰다(flesh.ts). 이 면의 높이 지도는 이 면이 깎은 것 그대로다.
 * - 저장점: 한 일(살펴본 마디 수)이 checkpointWork를 넘을 때마다 사본을 두고, maxCheckpoints를 넘으면 하나 걸러 버리고 간격을 두 배로.
 */
import { FLAG_MACHINE_EST, FLAG_START_EST, MOVE_ARC, MOVE_RAPID, PLANE_AXES } from '../model';
import type { BodyTouch, HeightGrid, SimRegions } from './grid';
import { toFacePoint } from './face';
import type { Flesh } from './flesh';
import { looseRapid, underRapid } from './guess';
import type { CutLoad } from './load';
import { bodySeen, type PreparedTool, type ToolBody } from './tool';

/** 엔진이 쓰는 이동 자료(NcPayload의 일부와 같은 꼴) */
export interface SimMoves {
  count: number;
  kind: Uint8Array;
  /** 점 xyz(길이 3*(count+1)) — 이동 i는 점 i → 점 i+1 */
  points: Float64Array;
  tool: Int32Array;
  flags: Uint16Array;
  arc: Int32Array;
  arcCenter: Float64Array;
  arcPlane: Uint8Array;
  arcSweep: Float64Array;
  /** 영역 이동(SIM_MOVE_REGION)의 영역 표 — 그 이동의 arc 값이 영역 번호다 */
  regions?: SimRegions;
  /** 581차: 깎지 않은(기운) 첫 절삭 이동(611차: 다른 면도 함께 보면 부품의 어디를 깎는지 모르는 첫 절삭 이동) — 그 뒤의 급속이 지난 살은 이미 없을 수 있어 빨갛게 칠하지 않는다(사건은 그대로 남긴다) */
  doubt?: number;
  /** 646차: 첫 이동이 떠나는 자리로 급속으로 왔다 */
  entry?: boolean;
  /** 647차: 소재를 절삭 범위에서 어림했으면 틀림없이 소재인 상자들([작은 X, 큰 X, 작은 Y, 큰 Y]를 이어 적음 — guess.ts sureBox). 거기에 닿지 않는 급속은 사건으로 남기되 급속의 색으로 칠하지 않는다 */
  guess?: readonly number[];
  /** 582차: 화면 → 고른 면의 좌표(affine.ts 꼴). 격자는 그 면의 좌표에 있고, 자리는 셈할 때마다 옮긴다(점 배열을 베끼지 않는다) */
  back?: Float64Array;
}

/** 시뮬레이션만 쓰는 이동 종류: 영역을 바닥 높이로(model.ts의 MOVE_* 다음 번호) */
export const SIM_MOVE_REGION = 4;

/** 이동 [0, move)를 다 하고 move번 이동을 frac(0~1)만큼 한 자리 */
export interface SimPosition {
  move: number;
  frac: number;
}

/** 급속이 소재를 깎은 이동(-1 = 첫 이동 앞의 급속 — SimMoves.entry) */
export interface SimEvent {
  move: number;
  /** 가장 깊게 깎은 깊이 */
  depth: number;
}

/** 576차: 자루(0)·홀더(1)가 남은 소재에 닿은 이동 — 파고든 깊이(그만큼 날 길이·홀더까지의 길이가 모자란다)와 그 자리(소재 윗면의 점) */
export interface SimHit {
  move: number;
  part: 0 | 1;
  depth: number;
  x: number;
  y: number;
  z: number;
}

export interface SimEngineOptions {
  /** 원호를 나눌 때 현의 처짐 한도(기본: 칸 크기의 1/4) */
  chordTol?: number;
  /** 급속 사건으로 볼 깊이(기본 0.01) */
  rapidTol?: number;
  /** 저장점 수 한도(기본 32) */
  maxCheckpoints?: number;
  /** 처음 저장점 간격(살펴본 마디 수, 기본 4백만) */
  checkpointWork?: number;
}

interface Checkpoint {
  move: number;
  h: Float32Array;
  mark: Uint8Array;
  events: number;
  hits: number;
}

/** 자리 맞추기: frac ≥ 1이면 다음 이동의 0으로, 범위 안으로 */
export function normalizePosition(p: SimPosition, count: number): SimPosition {
  let move = Math.floor(Number.isFinite(p.move) ? p.move : count);
  let frac = Number.isFinite(p.frac) ? Math.max(0, Math.min(1, p.frac)) : 0;
  if (frac >= 1) {
    move++;
    frac = 0;
  }
  if (move >= count) return { move: count, frac: 0 };
  if (move < 0) return { move: 0, frac: 0 };
  return { move, frac };
}

/** a가 b보다 앞이면 음수 */
export function comparePosition(a: SimPosition, b: SimPosition): number {
  return a.move !== b.move ? a.move - b.move : a.frac - b.frac;
}

/** 이동 i를 frac만큼 간 길을 선분으로: 원호 · 나선은 현의 처짐이 tol 안인 선분들로 나눈다 */
export function eachChord(m: SimMoves, i: number, frac: number, tol: number, seg: (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => void): void {
  const p = m.points;
  const k = i * 3;
  const sx = p[k]!;
  const sy = p[k + 1]!;
  const sz = p[k + 2]!;
  const ex = p[k + 3]!;
  const ey = p[k + 4]!;
  const ez = p[k + 5]!;
  const a = m.arc[i]!;
  if (m.kind[i] === MOVE_ARC && a >= 0 && a < m.arcPlane.length) {
    const c = [m.arcCenter[a * 3]!, m.arcCenter[a * 3 + 1]!, m.arcCenter[a * 3 + 2]!];
    const [a0, a1, a2] = PLANE_AXES[m.arcPlane[a]!] ?? PLANE_AXES[0]!;
    const s = [sx, sy, sz];
    const e = [ex, ey, ez];
    const u0 = s[a0]! - c[a0]!;
    const v0 = s[a1]! - c[a1]!;
    const r0 = Math.hypot(u0, v0);
    const r1 = Math.hypot(e[a0]! - c[a0]!, e[a1]! - c[a1]!);
    const t0 = Math.atan2(v0, u0);
    const sweep = m.arcSweep[a]!;
    const sw = sweep * frac;
    const rmax = Math.max(r0, r1);
    const maxAngle = rmax > tol ? 2 * Math.acos(1 - tol / rmax) : Math.PI / 2;
    const n = Math.max(1, Math.min(20000, Math.ceil(Math.abs(sw) / Math.max(1e-6, maxAngle) - 1e-9)));
    const l0 = s[a2]!;
    const dl = e[a2]! - l0;
    const q = [0, 0, 0];
    let px = sx;
    let py = sy;
    let pz = sz;
    for (let j = 1; j <= n; j++) {
      if (j === n && frac >= 1) {
        q[0] = ex;
        q[1] = ey;
        q[2] = ez;
      } else {
        const f = (j / n) * frac;
        const ang = t0 + sweep * f;
        const r = r0 + (r1 - r0) * f;
        q[a0] = c[a0]! + r * Math.cos(ang);
        q[a1] = c[a1]! + r * Math.sin(ang);
        q[a2] = l0 + dl * f;
      }
      seg(px, py, pz, q[0]!, q[1]!, q[2]!);
      px = q[0]!;
      py = q[1]!;
      pz = q[2]!;
    }
  } else {
    const f = frac >= 1 ? 1 : frac;
    seg(sx, sy, sz, sx + (ex - sx) * f, sy + (ey - sy) * f, sz + (ez - sz) * f);
  }
}

/** 이동 i가 든 상자(고른 면의 좌표. 원호는 원 전체로 넉넉히)와 처음 · 끝의 높이 */
export function moveBox(m: SimMoves, i: number): { lo: number[]; hi: number[]; from: number; to: number } {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  const q = [0, 0, 0];
  const put = (x: number, y: number, z: number): void => {
    if (m.back) toFacePoint(m.back, x, y, z, q);
    else [q[0], q[1], q[2]] = [x, y, z];
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, q[k]!);
      hi[k] = Math.max(hi[k]!, q[k]!);
    }
  };
  const p = m.points;
  const o = i * 3;
  const a = m.arc[i]!;
  put(p[o]!, p[o + 1]!, p[o + 2]!);
  const from = q[2]!;
  put(p[o + 3]!, p[o + 4]!, p[o + 5]!);
  const to = q[2]!;
  if (m.kind[i] === MOVE_ARC && a >= 0 && a < m.arcPlane.length) {
    // 원호가 든 상자의 여덟 모서리
    const [u, v, w] = PLANE_AXES[m.arcPlane[a]!] ?? PLANE_AXES[0]!;
    const c = [m.arcCenter[a * 3]!, m.arcCenter[a * 3 + 1]!, m.arcCenter[a * 3 + 2]!];
    const r = Math.max(Math.hypot(p[o + u]! - c[u]!, p[o + v]! - c[v]!), Math.hypot(p[o + 3 + u]! - c[u]!, p[o + 3 + v]! - c[v]!));
    for (let k = 0; k < 8; k++) {
      const e = [0, 0, 0];
      e[u] = c[u]! + (k & 1 ? r : -r);
      e[v] = c[v]! + (k & 2 ? r : -r);
      e[w] = p[o + (k & 4 ? 3 : 0) + w]!;
      put(e[0]!, e[1]!, e[2]!);
    }
  }
  return { lo, hi, from, to };
}

export class SimEngine {
  /** 이동 [0, done)를 다 했다 */
  done = 0;
  /** done번 이동을 이만큼 했다(0 = 안 함) */
  partial = 0;
  /** 급속이 소재를 깎은 이동(이동 차례) */
  events: SimEvent[] = [];
  /** 576차: 자루·홀더가 소재에 닿은 이동(이동 차례, 한 이동에 자루·홀더 하나씩까지) */
  hits: SimHit[] = [];
  /** 655차: 사건 가운데, 어림한 소재에서만 닿은 급속(이동 차례). 길은 틀림없는 데(SimMoves.guess)를 지나도 거기 살이 이미 깎여 나갔으면 여기에 든다. 어림한 바닥보다 더 깊이 지난 것도(guess.ts underRapid) */
  loose: number[] = [];
  /** 지금까지 한 일(살펴본 마디 수, 되감아도 줄지 않음) */
  work = 0;
  /** 되감은 횟수 */
  rewinds = 0;
  /** 605차: 처음 깎는 이동에서 걷어 낸 양을 적는 것(없으면 재지 않는다). 높이는 있으나 없으나 같다 */
  load: CutLoad | null = null;
  /** 611차: 다른 면에서도 깎인 소재(없으면 이 면의 소재만 본다) */
  flesh: Flesh | null = null;
  private readonly chordTol: number;
  private readonly rapidTol: number;
  private readonly maxCps: number;
  private cpEvery: number;
  private sinceCp = 0;
  private cps: Checkpoint[] = [];

  constructor(
    readonly moves: SimMoves,
    readonly grid: HeightGrid,
    private readonly toolFor: (tool: number) => PreparedTool,
    opts: SimEngineOptions = {},
  ) {
    const s = grid.spec;
    this.chordTol = opts.chordTol ?? Math.min(s.dx, s.dy) / 4;
    this.rapidTol = opts.rapidTol ?? 0.01;
    grid.rapidTol = this.rapidTol;
    this.maxCps = Math.max(1, Math.floor(opts.maxCheckpoints ?? 32));
    this.cpEvery = Math.max(1, opts.checkpointWork ?? 4_000_000);
  }

  get position(): SimPosition {
    return { move: this.done, frac: this.partial };
  }

  /** 저장점 수와 그 메모리(바이트) */
  get checkpointInfo(): { count: number; bytes: number } {
    let bytes = 0;
    for (const c of this.cps) bytes += c.h.byteLength + c.mark.byteLength;
    return { count: this.cps.length, bytes };
  }

  /**
   * target까지 나아간다(뒤면 되감는다). budgetMs를 넘기면 이동 사이에서 멈추고 false — 다시 부르면 이어 간다. 다 가면 true
   */
  advance(target: SimPosition, budgetMs = Infinity, now: () => number = () => performance.now()): boolean {
    const tgt = normalizePosition(target, this.moves.count);
    if (comparePosition(tgt, this.position) < 0) this.rewind(tgt);
    const t0 = budgetMs === Infinity ? 0 : now();
    if (this.flesh) this.grid.flesh = this.flesh;
    /** 다른 면들이 다음 이동의 앞까지 왔나 */
    const met = (): boolean => !this.flesh || !this.near(this.done) || this.flesh.upTo(this.done, budgetMs === Infinity ? budgetMs : Math.max(1, budgetMs - (now() - t0)), now);
    while (this.done < tgt.move) {
      if (!met()) return false;
      const w = this.applyMove(this.done, 1);
      this.done++;
      this.partial = 0;
      this.afterMove(w);
      if (budgetMs !== Infinity && now() - t0 > budgetMs) return this.done >= tgt.move && tgt.frac <= this.partial;
    }
    if (tgt.frac > this.partial) {
      if (!met()) return false;
      this.applyMove(this.done, tgt.frac);
      this.partial = tgt.frac;
    }
    return true;
  }

  /** 되감기: target보다 앞인 가장 늦은 저장점(없으면 처음)으로 */
  private rewind(tgt: SimPosition): void {
    this.rewinds++;
    this.load?.drop();
    let cp: Checkpoint | null = null;
    for (const c of this.cps) if (c.move <= tgt.move) cp = c;
    this.grid.restore(cp);
    if (this.flesh) this.grid.forget();
    this.done = cp ? cp.move : 0;
    this.partial = 0;
    this.events.length = cp ? cp.events : 0;
    while (this.loose.length && this.loose[this.loose.length - 1]! >= this.done) this.loose.pop();
    // 첫 이동 앞의 급속은 처음부터 다시 볼 때 다시 적는다
    if (!this.done) this.loose = [];
    this.hits.length = cp ? cp.hits : 0;
    this.sinceCp = 0;
  }

  /** 611차: 이동 i의 급속이나 자루 · 홀더(612차: 깎는 양을 재는 중이면 날도)가 이 면의 소재 가까이 내려오는가(넉넉히 본다). 아니면 다른 면을 깎아 볼 까닭이 없다 */
  private near(i: number): boolean {
    const m = this.moves;
    if (m.flags[i]! & FLAG_MACHINE_EST || m.kind[i] === SIM_MOVE_REGION) return false;
    const t = this.toolFor(m.tool[i]!);
    const rapid = m.kind[i] === MOVE_RAPID;
    // 612차: 깎는 양을 처음 재는 이동이면 급속이 아니어도
    const swept = rapid || this.load?.known === i;
    if (!swept && !t.bodies?.length) return false;
    const { lo, hi, from, to } = moveBox(m, i);
    // 곧게 물러나는 이동은 이미 지나온 자리다
    if (m.kind[i] !== MOVE_ARC && to >= from && Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!) < 1e-9) return false;
    const over = (r: number, up: number): boolean => this.grid.over(lo[0]! - r, hi[0]! + r, lo[1]! - r, hi[1]! + r, lo[2]! + up);
    return (swept && over(t.r, 0)) || !!t.bodies?.some((b) => over(b.r, b.up));
  }

  private afterMove(work: number): void {
    this.sinceCp += work;
    const last = this.cps.length ? this.cps[this.cps.length - 1]!.move : 0;
    if (this.sinceCp < this.cpEvery || this.done <= last) return;
    const s = this.grid.snapshot();
    this.cps.push({ move: this.done, h: s.h, mark: s.mark, events: this.events.length, hits: this.hits.length });
    this.sinceCp = 0;
    if (this.cps.length > this.maxCps) {
      // 하나 걸러 남기고 간격을 두 배로(저장점이 프로그램 전체에 고르게 남는다)
      this.cps = this.cps.filter((_, k) => k % 2 === 1);
      this.cpEvery *= 2;
    }
  }

  /**
   * 645차: 기계 끝처럼 높이를 어림한 데서 급속으로 내려온 이동은 길을 모르지만 끝점은 안다. 끝점이 소재 안이면 거기까지 급속으로 내려간 것이다.
   * 전에는 그런 이동을 통째로 건너뛰어, 원점이 높은 자리나 두꺼운 소재에 다가가는 높이가 소재의 윗면보다 낮아도 말하지 않았다. 면을 골라 깎을 때는 전처럼 보지 않는다
   */
  private lands(i: number): boolean {
    const { moves: m } = this;
    return m.kind[i] === MOVE_RAPID && !!(m.flags[i]! & FLAG_START_EST) && this.sunk(i) > this.rapidTol;
  }
  /** 646차: 길을 모르는 급속 i(-1 = 첫 이동 앞의 것)의 끝점에서 날이 소재에 잠긴 깊이. 옆면에 꼭 맞닿은 것은 잠긴 것이 아니다 */
  private sunk(i: number, paint = false): number {
    const { moves: m, grid: g } = this;
    if (m.back || this.flesh) return 0;
    const [x, y, z] = [m.points[i * 3 + 3]!, m.points[i * 3 + 4]!, m.points[i * 3 + 5]!];
    const t = this.toolFor(m.tool[Math.max(0, i)]!);
    if (!(z < g.spec.top)) return 0;
    return g.sunk(x, y, z, t, paint);
  }
  /** 646차: 첫 이동 앞의 급속이 소재 안에서 끝났으면 이동 -1의 사건으로. 걷어 낸 살은 전처럼 첫 이동의 것으로 셈한다 */
  private enter(): void {
    if (!this.moves.entry) return;
    this.grid.paintRapid = this.paints(-1);
    const depth = this.sunk(-1, true);
    this.settle(-1);
    if (depth > this.rapidTol) this.note(-1, depth);
  }
  /** 급속의 사건을 적는다. sure = 틀림없는 데의 살에 닿았나. 재생 자리에서 나눠 깎은 이동은 한 몫이라도 틀림없이 닿았으면 그렇다 */
  private note(i: number, depth: number, sure = this.sure): void {
    const last = this.events[this.events.length - 1];
    const was = last && last.move === i;
    if (was) last.depth = Math.max(last.depth, depth);
    else this.events.push({ move: i, depth });
    if (!sure && !was) this.loose.push(i);
    else if (sure && this.loose[this.loose.length - 1] === i) this.loose.pop();
  }
  /** 마지막으로 본 급속이 틀림없는 데의 살에 닿았나. 소재를 넣은 문서에서는 늘 그렇다 */
  private sure = true;
  /** 655차: 모아 둔 마디(grid.ts watch)에서, 급속이 틀림없는 데의 살을 깎았는지 보고 칠한다 */
  private settle(i: number): void {
    const { grid: g } = this;
    const w = g.watch;
    if (!w) return;
    g.watch = null;
    this.sure = w.met;
    if (w.met && i < (this.moves.doubt ?? Infinity)) g.redden(w.cut);
  }
  /** 급속 i가 지난 살을 급속의 색으로 칠하나: 깎지 않은 이동의 뒤도 아니고, 어림한 소재에서만 닿은 것도 아닐 때 */
  private paints(i: number): boolean {
    const { moves: m, grid: g } = this;
    this.sure = true;
    // 재생 자리에서 나눠 깎는 이동: 앞의 몫이 틀림없이 닿았으면 나머지도 그 색으로
    const last = this.events[this.events.length - 1];
    const known = last?.move === i && this.loose[this.loose.length - 1] !== i;
    if (!known && m.guess && (i < 0 || m.kind[i] === MOVE_RAPID)) {
      const t = this.toolFor(m.tool[Math.max(0, i)]!);
      this.sure = !looseRapid(m, i, t.r, g.spec.top, this.rapidTol);
      // 655차: 길이 틀림없는 데를 지나도 거기 살이 이미 깎여 나갔으면, 닿은 것은 어림한 소재의 나머지다. 깎는 마디를 모았다가 settle에서 가른다
      if (this.sure) g.watch = { boxes: m.guess, met: false, cut: [] };
    }
    return this.sure && i < (m.doubt ?? Infinity);
  }
  private landing(i: number, load: CutLoad | null): number {
    const { moves: m, grid: g } = this;
    const [x, y, z] = [m.points[i * 3 + 3]!, m.points[i * 3 + 4]!, m.points[i * 3 + 5]!];
    g.paintRapid = this.paints(i);
    load?.begin(i);
    g.trace = load;
    load?.segment(x, y, g.spec.top, x, y, z);
    const r = g.stampSegment(x, y, g.spec.top, x, y, z, this.toolFor(m.tool[i]!), true);
    load?.done();
    g.trace = null;
    load?.end();
    this.settle(i);
    if (r.rapidDepth > this.rapidTol) this.note(i, r.rapidDepth);
    const w = r.visited + 8;
    this.work += w;
    return w;
  }

  /** 이동 i를 frac만큼 내린다. 한 일(살펴본 마디 수)을 돌려준다 */
  private applyMove(i: number, frac: number): number {
    const m = this.moves;
    if (i < 0 || i >= m.count || frac <= 0) return 0;
    if (!i && !this.partial) this.enter();
    const load = this.load?.known === i ? this.load : null;
    if (m.flags[i]! & FLAG_MACHINE_EST) {
      if (frac < 1) return 0;
      if (this.lands(i)) return this.landing(i, load);
      load?.skip();
      return 0;
    }
    if (m.kind[i] === SIM_MOVE_REGION) {
      const w = m.regions ? this.grid.stampRegion(m.regions, m.arc[i]!).visited + 8 : 0;
      this.work += w;
      return w;
    }
    const t = this.toolFor(m.tool[i]!);
    const rapid = m.kind[i] === MOVE_RAPID;
    const g = this.grid;
    if (this.flesh) g.age = this.flesh.age();
    g.paintRapid = this.paints(i);
    let work = 0;
    let depth = 0;
    const cell = Math.max(g.spec.dx, g.spec.dy);
    const bodies = t.bodies?.filter((b) => bodySeen(b.r, cell));
    const touched = bodies?.map((): BodyTouch => ({ depth: 0, t: 0, x: 0, y: 0, z: 0 }));
    const touch = (after: boolean, b: ToolBody, k: number, ...s: [number, number, number, number, number, number]): void => {
      work += g.touchSegment(...s, t.r, b.r - cell, b.up, this.rapidTol, after, touched![k]!);
    };
    const stamp = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): void => {
      bodies?.forEach((b, k) => {
        // 앞 선분에서 닿은 자리가 먼저다(같은 깊이면 먼저 닿은 곳을 남긴다)
        touched![k]!.t -= 1;
        touch(false, b, k, ax, ay, az, bx, by, bz);
      });
      load?.segment(ax, ay, az, bx, by, bz);
      const r = g.stampSegment(ax, ay, az, bx, by, bz, t, rapid);
      load?.done();
      work += r.visited + 8;
      if (r.rapidDepth > depth) depth = r.rapidDepth;
      // 가파르게 내려가며 옆으로 가면, 날이 막 깎고 지나온 바닥에 날보다 굵은 몸통이 내려앉을 수 있다
      if (bz < az) bodies?.forEach((b, k) => b.r - cell > t.r && touch(true, b, k, ax, ay, az, bx, by, bz));
    };
    load?.begin(i);
    g.trace = load;
    const { back } = m;
    const w = [0, 0, 0, 0, 0, 0];
    const seg = !back
      ? stamp
      : (...p: Parameters<typeof stamp>): void => {
          toFacePoint(back, p[0], p[1], p[2], w);
          toFacePoint(back, p[3], p[4], p[5], w, 3);
          stamp(w[0]!, w[1]!, w[2]!, w[3]!, w[4]!, w[5]!);
        };
    eachChord(m, i, frac, this.chordTol, seg);
    g.trace = null;
    if (load && frac >= 1) load.end();
    this.settle(i);
    if (rapid && depth > this.rapidTol) this.note(i, depth);
    else if (rapid && frac >= 1) {
      const under = underRapid(m, i, t.r, g.spec.bottom, this.rapidTol);
      if (under) this.note(i, under, false);
    }
    touched?.forEach((q, k) => {
      if (!q.depth) return;
      const { part } = bodies![k]!;
      const hit: SimHit = { move: i, part, depth: q.depth, x: q.x, y: q.y, z: q.z };
      // 이동을 나눠 깎을 때(재생 자리) 앞서 남긴 같은 이동의 것과 합친다
      const was = this.hits.slice(-2).find((o) => o.move === i && o.part === part);
      if (!was) this.hits.push(hit);
      else if (hit.depth > was.depth + 1e-6) Object.assign(was, hit);
    });
    this.work += work;
    return work;
  }
}
