/**
 * 공구 반경 보정 경로(G41/G42 … G40, Heidenhain RL/RR … R0).
 *
 * 프로그램 경로(NcProgram.moves)는 그대로 두고, 보정 구간(NcProgram.compRuns)마다 공구 중심 경로를 따로 계산한다.
 * - 요소(직선·호)를 보정 쪽으로 반지름만큼 옮긴다: 직선은 평행 이동, 호는 반지름을 늘이거나 줄인다.
 * - 모서리: 보정 쪽이 안쪽이면 옮긴 두 요소의 교점까지 자르고(직선·호 모든 짝), 바깥쪽이면 모서리점을 중심으로
 *   반지름 r인 호로 잇는다. 교점이 요소 밖이면(요소가 공구보다 짧음) 두 끝을 직선으로 잇고 간섭 경고를 남긴다.
 * - 들어가기: 보정을 켠 뒤 첫 평면 이동은 시작점(보정 없음)에서, 다음 요소 시작 방향에 수직으로 옮긴 점까지 직선.
 *   LinuxCNC 방언(설명서 "Cutter Compensation"·G40·G41/G42): 보정을 켠 뒤 평면 급속이 이어지면 마지막 급속만 보정 자리로 가므로 앞 급속은
 *   보정 없이 그리고 마지막 급속을 들어가기로 본다. 들어가기가 공구 반지름보다 짧거나, 보정을 끈 첫 이동이 원호이거나 공구 지름보다 짧은 직선이면 경고한다
 *   (길이는 보정 평면 안 — 프로그램 점끼리).
 * - 나오기: 보정을 끈 뒤 첫 이동은 마지막 요소 끝에서 수직으로 옮긴 점에서 프로그램 끝점까지 직선.
 * - 평면에 수직인 이동(Z만)은 그 자리에서 수직 축만 움직인다. 보정 평면 밖의 호는 현(직선)으로 본다.
 *   621차: 보정을 끈 뒤 평면에서 움직이기 전의 Z도 같다(`G40` 다음의 `G0 Z50`, `L Z+50 R0`): 옮긴 만큼은 평면에서 움직이는 첫 이동에서 사라진다. 전에는 그 Z가 비스듬히 윤곽 위로 가,
 *   그 길로 깎으면 부품의 벽을 긁었다. 켠 뒤 평면에서 움직이기 전의 Z는 옮기지 않은 자리에서 간다. LinuxCNC는 끈 다음 이동이 긴 직선이어야 한다고만 적어 전처럼 그 이동에서 나온다
 * - 반지름이 음수면 보정 쪽을 바꾼다(Fanuc의 음수 보정 값과 같은 뜻).
 * - 한 축 대칭 아래의 구간(run.mirror — 47차)은 보정 쪽을 바꾼다: 이동은 이미 대칭된 표시 좌표라, 프로그램 좌표에서 G41/G42로 계산해 대칭한 것과 같게.
 * - 선반 공구 끝 R 보정(선반 모드의 XZ 구간): 노즈 반지름을 둥근 공구로 보고 위와 같이 노즈 중심 경로를 구한 뒤, 공구 방향(1~8)이 있으면
 *   구간 전체를 노즈 중심에서 가상 공구 끝(조정점)으로 옮긴다(LATHE_TIP). 들어가기의 시작점·나오기의 끝점은 보정 없는 프로그램 점 그대로다.
 * - 보정 중에 D만 바꿈(566차 — LinuxCNC는 오류라 뺌): 앞 구간의 끝 모서리는 옛 반지름으로 잇고, 새 D를 적은 블록 전체에 걸쳐 옛 거리에서 새 거리로 비스듬히 옮겨 간다
 *   (원호면 나선). 근거: SINUMERIK 840D sl 기초 설명서(255·256쪽 「A modified tool radius is active with effect from the block in which the new D number is programmed」,
 *   새 등거리는 끝점에서 닿음 — 직선은 inclined path, 원은 나선). Fanuc 계열도 같은 뜻으로 정함. 반지름 0(D0)으로 바꾸거나 0에서 바꾸는 것도 같다
 * - 감긴 회전축·기울인 평면의 원호(574차): 이동은 짧은 직선 조각이지만 보정은 처음 원호 하나로 셈한다(NcProgram.bentArcs) — 전에는 조각마다 옮겨,
 *   모서리에서 첫 조각이 공구보다 짧다며 거짓 간섭을 알리고 모서리가 1 mm 넘게 튀었다. 그린 조각에는 지나는 자리의 이동 번호를 차례로 붙인다
 * 조각마다 원래 이동 번호를 붙인다(재생·고르기에서 같은 줄로 이어진다). 다른 NC 해석기 코드를 보지 않고 일반 기하로 짰다.
 */
import { toFrame } from './affine';
import { MOVE_ARC, MOVE_RAPID, PLANE_AXES, bentArcOf, usesFanucTip, type NcBentArcs, type NcCompRun, type NcProgram } from './model';

/**
 * LinuxCNC 선반 공구 방향(설명서 Lathe User Information의 "Tool Positions" 그림 — 0°는 Z+, 시계 방향 90°가 X+):
 * 노즈 반지름 중심에서 가상 공구 끝(조정점 — X·Z축과 나란하게 노즈 원에 접하는 두 선의 교점)까지를 노즈 반지름 단위의 [dz, dx]로.
 * 7(0°) Z+ · 2(45°) Z+X+ · 6(90°) X+ · 1(135°) Z−X+ · 5(180°) Z− · 4(225°) Z−X− · 8(270°) X− · 3(315°) Z+X−, 9는 노즈 중심.
 * 0은 설명서가 정하지 않아 없음과 같이 본다(노즈 중심 — 경고)
 */
export const LATHE_TIP: Readonly<Record<number, readonly [number, number]>> = {
  1: [-1, 1],
  2: [1, 1],
  3: [1, -1],
  4: [-1, -1],
  5: [-1, 0],
  6: [0, 1],
  7: [1, 0],
  8: [0, -1],
  9: [0, 0],
};

export interface CompPathOptions {
  /** 모든 구간에 쓸 공구 반지름(주면 프로그램에서 찾은 값 대신) */
  radius?: number;
  /** 프로그램에서 반지름을 찾지 못한 구간에 쓸 값(없으면 그 구간은 계산하지 않음) */
  defaultRadius?: number;
  /** 경고 글의 줄 표기(0부터 줄 → 뒤에 "번 줄"이 붙는 글). 여러 파일 작업이면 앱이 이은 글의 줄 대신 파일 이름과 그 파일의 줄을 준다(없으면 줄 번호) */
  lineText?: (line: number) => string;
}

/** 계산한 보정 경로: 조각(직선·호) 구조 배열 */
export interface NcCompPath {
  count: number;
  /** 0 직선, 1 호 */
  kind: Uint8Array;
  /** 원래 이동 번호(오름차순) */
  move: Uint32Array;
  /** 시작·끝 xyz(조각마다 6) */
  points: Float64Array;
  /** 호 중심 xyz(직선이면 0) */
  center: Float64Array;
  /** 호 중심각(라디안, 평면 법선 기준 반시계 +) */
  sweep: Float64Array;
  plane: Uint8Array;
  /** 구간과 실제로 쓴 반지름(계산하지 못했으면 computed = false). tip = 선반 가상 공구 끝으로 옮겼는지(공구 방향 1~8) */
  runs: (NcCompRun & { used: number; computed: boolean; tip?: boolean })[];
  warnings: string[];
}

const EPS = 1e-7;
/**
 * 575차: 좌표를 소수 셋째 자리(인치는 넷째)로 적은 것이 만드는 어긋남의 한도(mm) — 끝점과 중심이 저마다 반 자리씩 어긋난 만큼(mm 0.0014, 인치 0.0036).
 * 이만큼은 윤곽의 뜻이 아니라 적은 자리다: 접한 이음의 틈 · 공구와 같은 반지름 · 옮긴 뒤 길이가 0이 된 직선을 이 안에서 본다.
 * 전에는 1e-7이라, 반지름이 공구와 같은 모서리를 소수 셋째 자리로 적으면 놓인 각에 따라 「간섭 가능」이 뜨기도 뜨지 않기도 했다
 */
const ROUNDING = 0.004;
const TAU = Math.PI * 2;

interface El {
  m: number;
  /** 이 요소를 이루는 이동 수 - 1(나눈 원호만 — 그 밖은 0) */
  n: number;
  arc: boolean;
  su: number;
  sv: number;
  eu: number;
  ev: number;
  sw: number;
  ew: number;
  cu: number;
  cv: number;
  sweep: number;
  planar: boolean;
}

type P2 = [number, number];

function wrapPi(a: number): number {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  else if (a <= -Math.PI) a += TAU;
  return a;
}

/** 요소 끝(end) 또는 시작의 단위 접선 */
function tanAt(el: El, end: boolean): P2 {
  if (!el.arc) {
    const dx = el.eu - el.su;
    const dy = el.ev - el.sv;
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  }
  const ux = (end ? el.eu : el.su) - el.cu;
  const uy = (end ? el.ev : el.sv) - el.cv;
  const r = Math.hypot(ux, uy) || 1;
  return el.sweep > 0 ? [-uy / r, ux / r] : [uy / r, -ux / r];
}

/** 요소 끝·시작을 보정 쪽으로 sr(= 쪽 부호 × 반지름)만큼 옮긴 점: p + sr·(왼쪽 법선) */
function offAt(el: El, end: boolean, sr: number): P2 {
  const t = tanAt(el, end);
  const pu = end ? el.eu : el.su;
  const pv = end ? el.ev : el.sv;
  return [pu - t[1] * sr, pv + t[0] * sr];
}

/**
 * 575차: 옮긴 호의 끝(end)·시작이 중심에서 떨어진 부호 있는 거리 — 안쪽 원호가 공구보다 작으면 음수(중심 반대쪽으로 뒤집힘).
 * 뒤집힌 호의 각은 처음 자리에서 반 바퀴 돌아간 쪽을 기준으로 잰다: 처음 자리에서 재면 딱 ±180도라 반올림이 부호를 갈라, 같은 윤곽이 놓인 각에 따라
 * 「원호가 남지 않음」이 되거나 한 바퀴를 더 돌았다
 */
function reach(el: El, end: boolean, sr: number): number {
  return Math.hypot((end ? el.eu : el.su) - el.cu, (end ? el.ev : el.sv) - el.cv) - (el.sweep > 0 ? sr : -sr);
}

/** 옮긴 끝(end)·시작 x가 처음 자리(뒤집혔으면 그 반대쪽)에서 돌아간 각. 중심에 닿은 점은 각이 없어 0 */
function turned(el: El, end: boolean, x: P2, sr: number): number {
  const [dx, dy] = [x[0] - el.cu, x[1] - el.cv];
  if (Math.hypot(dx, dy) <= EPS) return 0;
  const s = reach(el, end, sr) < 0 ? -1 : 1;
  return wrapPi(Math.atan2(s * dy, s * dx) - Math.atan2((end ? el.ev : el.sv) - el.cv, (end ? el.eu : el.su) - el.cu));
}

/** 옮긴 호(sr)의 각 범위 안인지 */
function inArc(el: El, u: number, v: number, sr: number): boolean {
  if (Math.abs(el.sweep) >= TAU - 1e-9) return true;
  const s = reach(el, false, sr) < 0 ? -1 : 1;
  const t0 = Math.atan2(s * (el.sv - el.cv), s * (el.su - el.cu));
  const t = Math.atan2(v - el.cv, u - el.cu);
  let d = el.sweep > 0 ? t - t0 : t0 - t;
  d = ((d % TAU) + TAU) % TAU;
  const slack = 1e-6;
  return d <= Math.abs(el.sweep) + slack || d >= TAU - slack;
}

/** 옮긴 요소의 기하: 직선(시작·끝) 또는 원(중심·반지름) */
type Geo = { line: true; a: P2; b: P2 } | { line: false; c: P2; r: number };

function geoOf(el: El, sr: number, atEnd: boolean): Geo {
  if (!el.arc) return { line: true, a: offAt(el, false, sr), b: offAt(el, true, sr) };
  const p = offAt(el, atEnd, sr);
  return { line: false, c: [el.cu, el.cv], r: Math.hypot(p[0] - el.cu, p[1] - el.cv) };
}

function lineParam(g: { a: P2; b: P2 }, x: P2): number {
  const dx = g.b[0] - g.a[0];
  const dy = g.b[1] - g.a[1];
  const l2 = dx * dx + dy * dy;
  return l2 > 0 ? ((x[0] - g.a[0]) * dx + (x[1] - g.a[1]) * dy) / l2 : 0;
}

function lineCircle(a: P2, b: P2, c: P2, r: number, out: P2[]): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const fx = a[0] - c[0];
  const fy = a[1] - c[1];
  const A = dx * dx + dy * dy;
  if (A < 1e-24) return;
  const B = 2 * (fx * dx + fy * dy);
  const C = fx * fx + fy * fy - r * r;
  let disc = B * B - 4 * A * C;
  if (disc < 0) {
    if (disc > -1e-9 * Math.max(1, B * B)) disc = 0;
    else return;
  }
  const s = Math.sqrt(disc);
  for (const t of disc === 0 ? [-B / (2 * A)] : [(-B - s) / (2 * A), (-B + s) / (2 * A)]) out.push([a[0] + t * dx, a[1] + t * dy]);
}

function circleCircle(c1: P2, r1: number, c2: P2, r2: number, out: P2[]): void {
  const dx = c2[0] - c1[0];
  const dy = c2[1] - c1[1];
  const d = Math.hypot(dx, dy);
  if (d < 1e-12) return;
  if (d > r1 + r2 + 1e-9 || d < Math.abs(r1 - r2) - 1e-9) return;
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const mx = c1[0] + (a * dx) / d;
  const my = c1[1] + (a * dy) / d;
  out.push([mx - (h * dy) / d, my + (h * dx) / d]);
  if (h > 1e-12) out.push([mx + (h * dy) / d, my - (h * dx) / d]);
}

/** 안쪽 모서리: 옮긴 A(끝 쪽)와 옮긴 B(시작 쪽)의 교점 가운데 모서리점 P에 가장 가까운 것 */
function intersect(A: El, B: El, sr: number, P: P2): P2 | null {
  const ga = geoOf(A, sr, true);
  const gb = geoOf(B, sr, false);
  const cand: P2[] = [];
  if (ga.line && gb.line) {
    const dax = ga.b[0] - ga.a[0];
    const day = ga.b[1] - ga.a[1];
    const dbx = gb.b[0] - gb.a[0];
    const dby = gb.b[1] - gb.a[1];
    const den = dax * dby - day * dbx;
    if (Math.abs(den) > 1e-18) {
      const qx = gb.a[0] - ga.a[0];
      const qy = gb.a[1] - ga.a[1];
      const t = (qx * dby - qy * dbx) / den;
      cand.push([ga.a[0] + t * dax, ga.a[1] + t * day]);
    }
  } else if (ga.line && !gb.line) lineCircle(ga.a, ga.b, gb.c, gb.r, cand);
  else if (!ga.line && gb.line) lineCircle(gb.a, gb.b, ga.c, ga.r, cand);
  else if (!ga.line && !gb.line) circleCircle(ga.c, ga.r, gb.c, gb.r, cand);
  let best: P2 | null = null;
  let bd = Infinity;
  const tl = 1e-6;
  for (const x of cand) {
    if (ga.line) {
      const t = lineParam(ga, x);
      if (t < -tl || t > 1 + tl) continue;
    } else if (!inArc(A, x[0], x[1], sr)) continue;
    if (gb.line) {
      const t = lineParam(gb, x);
      if (t < -tl || t > 1 + tl) continue;
    } else if (!inArc(B, x[0], x[1], sr)) continue;
    const d = Math.hypot(x[0] - P[0], x[1] - P[1]);
    if (d < bd) {
      bd = d;
      best = x;
    }
  }
  return best;
}

/**
 * 옮긴 두 끝이 만나지 않는 것이 좌표를 적은 자리(ROUNDING) 때문인지: 벌어진 틈이 그 안이거나, 이미 「작거나 같음」으로 알린 원호의 접한 이음이다.
 * 짧은 직선을 이은 오목한 곡선은 꺾임이 작아도 틈이 커서 여기 들지 않는다(진짜 간섭)
 */
function written(A: El, B: El, sr: number, gap: number, cross: number, dot: number): boolean {
  if (gap <= ROUNDING) return true;
  if (!((A.arc && reach(A, true, sr) <= ROUNDING) || (B.arc && reach(B, false, sr) <= ROUNDING))) return false;
  const span = (el: El, end: boolean): number => (el.arc ? Math.hypot((end ? el.eu : el.su) - el.cu, (end ? el.ev : el.sv) - el.cv) : Math.hypot(el.eu - el.su, el.ev - el.sv));
  return dot > 0 && Math.abs(cross) <= ROUNDING * (1 / span(A, true) + 1 / span(B, false));
}

type Join = { arc: true; cu: number; cv: number; sweep: number } | { arc: false } | null;

/** 모서리 처리: A의 새 끝, B의 새 시작, 둘 사이를 잇는 것 */
function corner(A: El, B: El, sr: number, sigma: number): { aEnd: P2; bStart: P2; join: Join; gouge: boolean } {
  const oa = offAt(A, true, sr);
  const ob = offAt(B, false, sr);
  if (Math.hypot(oa[0] - ob[0], oa[1] - ob[1]) <= EPS) return { aEnd: oa, bStart: oa, join: null, gouge: false };
  const tA = tanAt(A, true);
  const tB = tanAt(B, false);
  const cross = tA[0] * tB[1] - tA[1] * tB[0];
  const dot = tA[0] * tB[0] + tA[1] * tB[1];
  const outside = sigma * cross < 0 || (Math.abs(cross) < 1e-9 && dot < 0);
  if (outside) {
    const ang = Math.atan2(Math.abs(cross), dot);
    return { aEnd: oa, bStart: ob, join: { arc: true, cu: A.eu, cv: A.ev, sweep: -sigma * ang }, gouge: false };
  }
  const x = intersect(A, B, sr, [A.eu, A.ev]);
  if (x) return { aEnd: x, bStart: x, join: null, gouge: false };
  return { aEnd: oa, bStart: ob, join: { arc: false }, gouge: !written(A, B, sr, Math.hypot(oa[0] - ob[0], oa[1] - ob[1]), cross, dot) };
}

class PieceBuf {
  kind: number[] = [];
  move: number[] = [];
  pts: number[] = [];
  ctr: number[] = [];
  sweep: number[] = [];
  plane: number[] = [];
  /** 지금 호를 이루는 이동 수 - 1(El.n) — 그 호의 조각에 이동 번호를 차례로 나눠 붙인다 */
  n = 0;
  /** 평면 좌표(u, v, w) → xyz */
  ax: readonly [number, number, number] = [0, 1, 2];
  pl = 0;
  /** 구간 전체를 평면 안에서 옮기는 양(선반 가상 공구 끝 — 밀링은 0) */
  du = 0;
  dv = 0;
  /** 572차: 기울인 작업 평면의 축(NcCompRun.frame) — 셈한 자리를 화면 좌표로 돌려놓는다 */
  frame: readonly number[] | undefined;
  private put(a: number[], u: number, v: number, w: number): void {
    const p = [0, 0, 0];
    // 옮기지 않으면 값 그대로(-0도 그대로 — 밀링 보정 값이 예전과 같게)
    p[this.ax[0]] = this.du ? u + this.du : u;
    p[this.ax[1]] = this.dv ? v + this.dv : v;
    p[this.ax[2]] = w;
    const q = toFrame(this.frame, p, false);
    a.push(q[0]!, q[1]!, q[2]!);
  }
  line(m: number, su: number, sv: number, sw: number, eu: number, ev: number, ew: number): void {
    if (Math.hypot(eu - su, ev - sv, ew - sw) < 1e-12) return;
    this.kind.push(0);
    this.move.push(m);
    this.put(this.pts, su, sv, sw);
    this.put(this.pts, eu, ev, ew);
    this.ctr.push(0, 0, 0);
    this.sweep.push(0);
    this.plane.push(this.pl);
  }
  arc(m: number, su: number, sv: number, sw: number, eu: number, ev: number, ew: number, cu: number, cv: number, sweep: number): void {
    if (Math.abs(sweep) < 1e-12) return this.line(m, su, sv, sw, eu, ev, ew);
    if (this.frame || this.n) {
      // 기운 평면의 호는 화면 평면의 호가 아니라 직선 조각(5도)으로. 574차: 화면 평면에서 도는 각(C축)의 나눈 원호는 이동마다 호 하나로
      const parts = this.n + 1;
      const n = this.frame ? Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 36) - 1e-9)) : parts;
      this.n = 0;
      const r = Math.hypot(su - cu, sv - cv);
      const t = Math.atan2(sv - cv, su - cu);
      let [u, v, w] = [su, sv, sw];
      for (let k = 1; k <= n; k++) {
        const last = k === n;
        const g = t + (sweep * k) / n;
        const [x, y, z] = last ? [eu, ev, ew] : [cu + r * Math.cos(g), cv + r * Math.sin(g), sw + ((ew - sw) * k) / n];
        const id = m + Math.floor(((k - 1) * parts) / n);
        if (this.frame) this.line(id, u, v, w, x!, y!, z!);
        else this.arc(id, u, v, w, x!, y!, z!, cu, cv, sweep / n);
        [u, v, w] = [x!, y!, z!];
      }
      return;
    }
    this.kind.push(1);
    this.move.push(m);
    this.put(this.pts, su, sv, sw);
    this.put(this.pts, eu, ev, ew);
    this.put(this.ctr, cu, cv, sw);
    this.sweep.push(sweep);
    this.plane.push(this.pl);
  }
  /** 3D 점 그대로(나오기 이동 끝처럼 평면 좌표로 바꾸지 않은 것) */
  line3(m: number, s: number[], e: number[]): void {
    if (Math.hypot(e[0]! - s[0]!, e[1]! - s[1]!, e[2]! - s[2]!) < 1e-12) return;
    this.kind.push(0);
    this.move.push(m);
    this.pts.push(s[0]!, s[1]!, s[2]!, e[0]!, e[1]!, e[2]!);
    this.ctr.push(0, 0, 0);
    this.sweep.push(0);
    this.plane.push(this.pl);
  }
}

const vec = (a: Float64Array, i: number): number[] => [a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!];
const sameFrame = (a: NcCompRun, b: NcCompRun): boolean => String(a.frame) === String(b.frame);

/** 보정 경로를 계산한다(보정 구간이 없으면 빈 결과) */
export function ncCompPath(p: NcProgram, opts: CompPathOptions = {}): NcCompPath {
  const m = p.moves;
  const pts = m.points;
  const bent = p.bentArcs;
  const warn = new Map<string, number>();
  const W = (msg: string, line: number): void => {
    if (!warn.has(msg)) warn.set(msg, line);
  };
  const at = opts.lineText ?? ((line: number): string => String(line + 1));
  const buf = new PieceBuf();
  const runs: NcCompPath['runs'] = [];
  const srcRuns = p.compRuns ?? [];
  type Carry = { run: NcCompRun; u: number; v: number; w: number; on: boolean };
  let carry: Carry | null = null;
  const radiusOf = (run: NcCompRun): number => {
    const r = opts.radius ?? run.radius;
    return !Number.isFinite(r) && opts.defaultRadius !== undefined ? opts.defaultRadius : r;
  };
  const elOf = (i: number, { plane, frame }: NcCompRun): El => {
    const [a0, a1, a2] = PLANE_AXES[plane] ?? PLANE_AXES[0]!;
    const k = i * 3;
    const s = toFrame(frame, [pts[k]!, pts[k + 1]!, pts[k + 2]!], true);
    // 574차: 나눈 원호 — 그 평면이 보정 평면일 때만 하나로 본다(아니면 전처럼 조각마다)
    const b = bentArcOf(bent, i);
    const flip = b >= 0 && bent!.move[b] === i ? toFrame(frame, vec(bent!.normal, b), true)[a2]! : 0;
    const whole = 1 - Math.abs(flip) < 1e-9;
    const n = whole ? bent!.moves[b]! - 1 : 0;
    const j = k + n * 3;
    const e = toFrame(frame, [pts[j + 3]!, pts[j + 4]!, pts[j + 5]!], true);
    const el: El = { m: i, n, arc: false, su: s[a0]!, sv: s[a1]!, eu: e[a0]!, ev: e[a1]!, sw: s[a2]!, ew: e[a2]!, cu: 0, cv: 0, sweep: 0, planar: false };
    const ai = m.arc[i]!;
    if (!frame && m.kind[i] === MOVE_ARC && p.arcs.plane[ai] === plane) {
      el.arc = true;
      el.cu = p.arcs.center[ai * 3 + a0]!;
      el.cv = p.arcs.center[ai * 3 + a1]!;
      el.sweep = p.arcs.sweep[ai]!;
    } else if (whole) {
      const c = toFrame(frame, vec(bent!.center, b), true);
      el.arc = true;
      el.cu = c[a0]!;
      el.cv = c[a1]!;
      el.sweep = bent!.sweep[b]! * Math.sign(flip);
    }
    el.planar = el.arc ? Math.hypot(el.su - el.cu, el.sv - el.cv) > EPS && Math.abs(el.sweep) > 1e-9 : Math.hypot(el.eu - el.su, el.ev - el.sv) > EPS;
    return el;
  };
  /** 566차: 같은 공구·쪽·평면으로 이어지며 D(반지름)만 바뀐 다음 구간의 첫 평면 요소(없으면 null) */
  const changed = (run: NcCompRun, next: NcCompRun | undefined): El | null => {
    if (!next || next.first !== run.end || next.plane !== run.plane || next.side !== run.side || !!next.mirror !== !!run.mirror || !sameFrame(run, next) || p.dialect === 'linuxcnc') return null;
    const [r0, r1] = [radiusOf(run), radiusOf(next)];
    if (!(Number.isFinite(r0) && Number.isFinite(r1) && r0 * r1 >= 0) || m.tool[run.first] !== m.tool[next.first]) return null;
    for (let i = next.first; i < next.end && i < m.count; i++) {
      const el = elOf(i, next);
      if (el.planar) return el;
      i += el.n;
    }
    return null;
  };
  for (let ri = 0; ri < srcRuns.length; ri++) {
    const run = srcRuns[ri]!;
    let r = radiusOf(run);
    const rec: NcCompPath['runs'][number] = { ...run, used: r, computed: false };
    runs.push(rec);
    if (!Number.isFinite(r)) {
      W(`보정 구간(${at(run.line)}번 줄): 공구 반지름을 몰라 보정 경로를 그리지 않음`, run.line);
      carry = null;
      continue;
    }
    const onward = changed(run, srcRuns[ri + 1]);
    const change = !!carry?.on;
    if (Math.abs(r) < 1e-12 && !change && !onward) {
      carry = null;
      continue;
    }
    // 선반(XZ): 공구 방향 1~8이면 구간을 노즈 중심에서 가상 공구 끝으로 옮긴다(u = Z, v = X — 반지름 부호 그대로 곱함)
    const lathe = !!p.lathe && run.plane === 1;
    const tipDir = lathe && run.orientation !== undefined ? LATHE_TIP[run.orientation] : undefined;
    buf.du = tipDir ? tipDir[0] * r : 0;
    buf.dv = tipDir ? tipDir[1] * r : 0;
    let sigma = (run.side === 1) !== !!run.mirror ? 1 : -1;
    if (r < 0) {
      sigma = -sigma;
      r = -r;
    }
    const sr = sigma * r;
    const ax = PLANE_AXES[run.plane] ?? PLANE_AXES[0]!;
    buf.ax = ax;
    buf.pl = run.plane;
    buf.frame = run.frame;
    const [a0, a1, a2] = ax;
    // 요소
    const els: El[] = [];
    for (let i = run.first; i < run.end && i < m.count; i++) {
      const el = elOf(i, run);
      i += el.n;
      if (m.kind[el.m] === MOVE_ARC && !el.arc) W('보정 평면 밖의 원호는 현(직선)으로 보고 보정함', m.line[el.m]!);
      if (el.arc) {
        const R = Math.hypot(el.su - el.cu, el.sv - el.cv);
        const k2 = el.sweep > 0 ? 1 : -1;
        if (R - sigma * r * k2 <= ROUNDING) W(`안쪽 원호 반지름(${round(Math.min(R, r))})이 공구 반지름(${round(r)})보다 작거나 같음 — 보정 경로가 뒤집힘`, m.line[el.m]!);
      }
      els.push(el);
    }
    const planar: number[] = [];
    els.forEach((el, k) => {
      if (el.planar) planar.push(k);
    });
    if (!planar.length) {
      // 621차: 앞 구간에서 옮긴 채 이어졌으면(G41 → G42 Z만) 그 자리에서 오르내린다
      if (carry && carry.run.end === run.first && carry.run.plane === run.plane && sameFrame(carry.run, run)) {
        const held: Carry = carry;
        for (const el of els) if (el.sw !== el.ew) buf.line(el.m, held.u, held.v, el.sw, held.u, held.v, el.ew);
        rec.computed = true;
        carry = { ...held, run, w: els.length ? els[els.length - 1]!.ew : held.w };
      } else carry = null;
      continue;
    }
    rec.computed = true;
    if (lathe) {
      if (tipDir && (tipDir[0] || tipDir[1])) rec.tip = true;
      if (!tipDir) W(`보정 구간(${at(run.line)}번 줄): 선반 공구 방향(1~9)을 몰라 노즈 반지름 중심 경로로 그림`, run.line);
      else if (rec.tip && p.dialect !== 'linuxcnc' && !usesFanucTip(p.dialect)) W('선반 공구 방향 번호는 LinuxCNC 설명서의 그림대로 읽음 — 다른 컨트롤러는 번호가 다를 수 있음', -1);
    }
    const contiguous = carry && carry.run.end === run.first && carry.run.plane === run.plane && sameFrame(carry.run, run);
    const lcnc = p.dialect === 'linuxcnc';
    if (lcnc && !contiguous) {
      // LinuxCNC(설명서 "Cutter Compensation" — Programming Entry Moves): G41/G42 뒤 급속이 여럿이면 마지막 급속만 보정 자리로 간다.
      // 앞 급속(과 그 사이 이동)은 보정 없이 프로그램 점 그대로 그리고, 이어지는 평면 급속 가운데 마지막 것을 들어가기로 본다
      let k0 = 0;
      const rapidTo = (a: number, b: number): boolean => {
        for (let j = a; j <= b; j++) if (m.kind[els[j]!.m] !== MOVE_RAPID) return false;
        return true;
      };
      while (k0 + 1 < planar.length && rapidTo(planar[k0]!, planar[k0 + 1]!)) k0++;
      for (let j = planar[0]!; j < planar[k0]!; j++) {
        const el = els[j]!;
        buf.line(el.m, el.su - buf.du, el.sv - buf.dv, el.sw, el.eu - buf.du, el.ev - buf.dv, el.ew);
      }
      planar.splice(0, k0);
    }
    // 621차: 켠 뒤 평면에서 움직이기 전의 Z(선반은 전처럼 그리지 않는다)
    if (!lathe && !change) {
      for (let j = 0; j < planar[0]!; j++) {
        const el = els[j]!;
        const [u, v] = contiguous ? [carry!.u, carry!.v] : [el.su, el.sv];
        if (el.sw !== el.ew) buf.line(el.m, u, v, el.sw, u, v, el.ew);
        if (contiguous) carry!.w = el.ew;
      }
    }
    const L = els[planar[0]!]!;
    if (L.arc && !change) W('보정을 켠 첫 이동이 원호 — 현(직선)으로 들어감', m.line[L.m]!);
    // LinuxCNC(설명서 G41/G42·Cutter Compensation): 들어가기 이동은 공구 반지름 이상 — 보정 평면 안 길이(프로그램 점끼리)로 본다
    if (lcnc && !contiguous) {
      const len = Math.hypot(L.eu - L.su, L.ev - L.sv);
      if (len < r - 1e-9) W(`들어가기 이동 길이(${round(len)})가 공구 반지름(${round(r)})보다 짧음 — LinuxCNC 설명서는 반지름 이상을 요구`, m.line[L.m]!);
    }
    const nextEl = planar.length > 1 ? els[planar[1]!]! : onward;
    const entryEnd = nextEl ? offAt(nextEl, false, sr) : offAt(L, true, sr);
    const su = contiguous ? carry!.u : L.su;
    const sv = contiguous ? carry!.v : L.sv;
    const sw0 = contiguous ? carry!.w : L.sw;
    // 들어가기 시작점은 옮기지 않는다(보정 없는 프로그램 점, 이어지는 구간이면 앞 구간이 끝난 자리) — put이 더할 양을 미리 뺀다
    const from: P2 = [buf.du ? su - buf.du : su, buf.dv ? sv - buf.dv : sv];
    if (!change) buf.line(L.m, from[0], from[1], sw0, entryEnd[0], entryEnd[1], L.ew);
    let cur: P2 = change ? from : entryEnd;
    let start: P2 = cur;
    let gouges = 0;
    const vertical = (el: El): void => buf.line(el.m, cur[0], cur[1], el.sw, cur[0], cur[1], el.ew);
    // D만 바뀐 구간은 들어가기가 없다 — 첫 요소도 앞 구간이 끝난 자리(옛 거리)에서 새 거리의 끝까지
    for (let q = change ? 0 : 1; q < planar.length; q++) {
      for (let j = q ? planar[q - 1]! + 1 : 0; j < planar[q]!; j++) vertical(els[j]!);
      const el = els[planar[q]!]!;
      const nx = q + 1 < planar.length ? els[planar[q + 1]!]! : onward;
      let end: P2;
      let next: P2 | null = null;
      let join: Join = null;
      if (nx) {
        const c = corner(el, nx, sr, sigma);
        end = c.aEnd;
        next = c.bStart;
        join = c.join;
        if (c.gouge) {
          gouges++;
          W('안쪽 모서리에서 옮긴 요소가 만나지 않음(요소가 공구 반지름보다 짧음) — 간섭 가능, 직선으로 이음', m.line[el.m]!);
        }
      } else end = offAt(el, true, sr);
      // 요소 조각
      if (!el.arc) {
        const dx = end[0] - start[0];
        const dy = end[1] - start[1];
        if (dx * (el.eu - el.su) + dy * (el.ev - el.sv) < -ROUNDING * Math.hypot(el.eu - el.su, el.ev - el.sv)) {
          gouges++;
          W('보정한 직선이 거꾸로 됨(요소가 공구 지름보다 짧음) — 간섭 가능', m.line[el.m]!);
        }
        buf.line(el.m, start[0], start[1], el.sw, end[0], end[1], el.ew);
      } else {
        // D만 바뀐 첫 요소의 시작은 옛 거리로 옮긴 자리다. 한쪽 끝만 뒤집혔으면 도는 쪽으로 반 바퀴를 더 돈다
        const s0 = change && !q ? sigma * Math.abs(radiusOf(carry!.run)) : sr;
        const half = reach(el, false, s0) < 0 === reach(el, true, sr) < 0 ? 0 : Math.PI;
        const sw = el.sweep + turned(el, true, end, sr) - turned(el, false, start, s0) + Math.sign(el.sweep) * half;
        const gone = Math.max(Math.hypot(start[0] - el.cu, start[1] - el.cv), Math.hypot(end[0] - el.cu, end[1] - el.cv)) <= ROUNDING;
        // 반지름이 공구와 같은 안쪽 원호는 중심 한 점으로 줄어든다(위의 「작거나 같음」 알림만)
        if (gone) buf.line(el.m, start[0], start[1], el.sw, end[0], end[1], el.ew);
        else if (Math.sign(sw) !== Math.sign(el.sweep) || Math.abs(sw) < 1e-9) {
          gouges++;
          W('보정한 원호가 남지 않음(모서리 교점이 원호를 넘음) — 간섭 가능, 직선으로 이음', m.line[el.m]!);
          buf.line(el.m, start[0], start[1], el.sw, end[0], end[1], el.ew);
        } else {
          buf.n = el.n;
          buf.arc(el.m, start[0], start[1], el.sw, end[0], end[1], el.ew, el.cu, el.cv, sw);
        }
      }
      cur = end;
      if (join && next) {
        if (join.arc) buf.arc(el.m + el.n, end[0], end[1], el.ew, next[0], next[1], el.ew, join.cu, join.cv, join.sweep);
        else buf.line(el.m + el.n, end[0], end[1], el.ew, next[0], next[1], el.ew);
        cur = next;
      }
      start = next ?? end;
    }
    const lastK = planar[planar.length - 1]!;
    for (let j = lastK + 1; j < els.length; j++) vertical(els[j]!);
    const lastW = els[els.length - 1]!.ew;
    // 구간이 끝난 자리(선반 가상 공구 끝이면 옮긴 자리)
    const endU = buf.du ? cur[0] + buf.du : cur[0];
    const endV = buf.dv ? cur[1] + buf.dv : cur[1];
    carry = { run, u: endU, v: endV, w: lastW, on: !!onward };
    // 나오기: 다음 구간이 바로 이어지면(G41 → G42) 그 구간의 들어가기가 이어 받는다
    const nextRun = srcRuns[ri + 1];
    let ex = run.end;
    let exitW = lastW;
    const until = Math.min(m.count, nextRun?.first ?? m.count);
    if (!lcnc && !lathe)
      while (ex < until) {
        const el = elOf(ex, run);
        if (el.planar || el.arc) break;
        buf.line(ex, endU, endV, el.sw, endU, endV, el.ew);
        exitW = el.ew;
        ex += el.n + 1;
      }
    // 끈 뒤 Z로만 움직이고 다시 켰으면 그 구간의 들어가기가 이어 받는다
    if (ex > run.end) carry = { ...carry, run: { ...run, end: ex }, w: exitW, on: false };
    if (ex < m.count && !(nextRun && nextRun.first === ex)) {
      const out = elOf(ex, run);
      // LinuxCNC(설명서 G40): 보정을 끈 다음 이동은 공구 지름보다 긴 직선이어야 하고, 원호이거나 더 짧으면 오류로 멈춘다 — 보정 평면 안 길이로 보고
      // 평면에 수직인 이동(Z만)은 설명서가 길이를 어떻게 재는지 정하지 않아 보지 않는다
      if (m.kind[ex] === MOVE_ARC || out.arc) W(lcnc ? '보정을 끈 첫 이동이 원호 — LinuxCNC는 오류로 멈춤(현(직선)으로 그림)' : '보정을 끈 첫 이동이 원호 — 현(직선)으로 나옴', m.line[ex]!);
      else if (lcnc) {
        const k = ex * 3;
        const len = Math.hypot(pts[k + 3 + a0]! - pts[k + a0]!, pts[k + 3 + a1]! - pts[k + a1]!);
        if (len > EPS && len < 2 * r - 1e-9) W(`보정을 끈 뒤 첫 직선 이동 길이(${round(len)})가 공구 지름(${round(2 * r)})보다 짧음 — LinuxCNC는 오류로 멈춤`, m.line[ex]!);
      }
      const s3 = [0, 0, 0];
      s3[a0] = endU;
      s3[a1] = endV;
      s3[a2] = exitW;
      const k = (ex + out.n + 1) * 3;
      buf.line3(ex, toFrame(run.frame, s3, false) as number[], [pts[k]!, pts[k + 1]!, pts[k + 2]!]);
      carry = null;
    }
    if (gouges > 1) W(`보정 구간(${at(run.line)}번 줄)에 간섭 의심 ${gouges}곳`, run.line);
  }
  const n = buf.kind.length;
  const lines: string[] = [];
  for (const [msg, line] of warn) lines.push(line >= 0 ? `${at(line)}번 줄: ${msg}` : msg);
  return {
    count: n,
    kind: Uint8Array.from(buf.kind),
    move: Uint32Array.from(buf.move),
    points: Float64Array.from(buf.pts),
    center: Float64Array.from(buf.ctr),
    sweep: Float64Array.from(buf.sweep),
    plane: Uint8Array.from(buf.plane),
    runs,
    warnings: lines,
  };
}

/** 621차: 이동 [from, to)만 떼어 at번부터 다시 센 보정 구간과 나눈 원호(걸친 원호는 뺀다). 이동을 자르거나 잇는 데서 함께 옮긴다 */
export function sliceComp(p: { compRuns?: readonly NcCompRun[]; bentArcs?: NcBentArcs }, from: number, to: number, at = 0): { compRuns: NcCompRun[]; bentArcs: NcBentArcs | null } {
  const compRuns = (p.compRuns ?? []).flatMap((r) => {
    const [first, end] = [Math.max(r.first, from), Math.min(r.end, to)];
    return first < end ? [{ ...r, first: first - from + at, end: end - from + at }] : [];
  });
  const b = p.bentArcs;
  if (!b) return { compRuns, bentArcs: null };
  const keep = Array.from(b.move.keys()).filter((k) => b.move[k]! >= from && b.move[k]! + b.moves[k]! <= to);
  const three = (a: Float64Array): Float64Array => Float64Array.from(keep.flatMap((k) => [a[k * 3]!, a[k * 3 + 1]!, a[k * 3 + 2]!]));
  return { compRuns, bentArcs: { count: keep.length, move: Uint32Array.from(keep, (k) => b.move[k]! - from + at), moves: Uint32Array.from(keep, (k) => b.moves[k]!), center: three(b.center), normal: three(b.normal), sweep: Float64Array.from(keep, (k) => b.sweep[k]!) } };
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/** 보정 경로 → 선분 쌍(호는 maxAngle로 나눔)과 선분마다 이동 번호. 251차: origin을 주면 그 점 기준 좌표로(원점에서 먼 장면의 묶음 원점 — scene.ts) */
export function compPathSegments(c: NcCompPath, maxAngle = Math.PI / 36, origin: readonly number[] = [0, 0, 0]): { positions: Float32Array; ids: Uint32Array } {
  const [ox, oy, oz] = origin as [number, number, number];
  const segN = new Uint32Array(c.count);
  let total = 0;
  for (let i = 0; i < c.count; i++) {
    const n = c.kind[i] === 1 ? Math.max(1, Math.min(4096, Math.ceil(Math.abs(c.sweep[i]!) / Math.max(1e-4, maxAngle) - 1e-9))) : 1;
    segN[i] = n;
    total += n;
  }
  const pos = new Float32Array(total * 6);
  const ids = new Uint32Array(total);
  let o = 0;
  const P = [0, 0, 0];
  for (let i = 0; i < c.count; i++) {
    const k = i * 6;
    const s = [c.points[k]!, c.points[k + 1]!, c.points[k + 2]!];
    const e = [c.points[k + 3]!, c.points[k + 4]!, c.points[k + 5]!];
    const n = segN[i]!;
    let px = s[0]!;
    let py = s[1]!;
    let pz = s[2]!;
    const [a0, a1, a2] = PLANE_AXES[c.plane[i]!] ?? PLANE_AXES[0]!;
    const cx = c.center[i * 3 + a0]!;
    const cy = c.center[i * 3 + a1]!;
    const r0 = Math.hypot(s[a0]! - cx, s[a1]! - cy);
    const r1 = Math.hypot(e[a0]! - cx, e[a1]! - cy);
    const t0 = Math.atan2(s[a1]! - cy, s[a0]! - cx);
    const sw = c.sweep[i]!;
    for (let j = 1; j <= n; j++) {
      let qx = e[0]!;
      let qy = e[1]!;
      let qz = e[2]!;
      if (j < n) {
        const f = j / n;
        const t = t0 + sw * f;
        const r = r0 + (r1 - r0) * f;
        P[a0] = cx + r * Math.cos(t);
        P[a1] = cy + r * Math.sin(t);
        P[a2] = s[a2]! + (e[a2]! - s[a2]!) * f;
        qx = P[0]!;
        qy = P[1]!;
        qz = P[2]!;
      }
      pos[o * 6] = px - ox;
      pos[o * 6 + 1] = py - oy;
      pos[o * 6 + 2] = pz - oz;
      pos[o * 6 + 3] = qx - ox;
      pos[o * 6 + 4] = qy - oy;
      pos[o * 6 + 5] = qz - oz;
      ids[o] = c.move[i]!;
      o++;
      px = qx;
      py = qy;
      pz = qz;
    }
  }
  return { positions: pos, ids };
}
