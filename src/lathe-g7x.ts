/**
 * LinuxCNC 선반 G70(다듬질)·G71/G72(거친 깎기 — .1·.2 포함)의 윤곽 기하. 순수 함수이고 XZ 단면 2차원 좌표를 쓴다
 * (u = Z, v = X 반지름, 원호 중심각은 u → v 반시계가 +, 곧 G18의 G3 방향). gcode.ts가 o-코드 서브루틴 Q를 읽어 요소로 넘긴다.
 *
 * 근거는 LinuxCNC 설명서 G-code 절 "G70 Lathe finishing cycle"·"G71 G72 Lathe roughing cycles"다.
 * - 윤곽: G0(G1로 봄)·G1·G2·G3. 이동마다 A(그 끝에 넣을 둥글리기 반지름)·C(같은 크기 둥글리기와 두 끝이 같은 모따기 직선)
 * - G71은 Z, G72는 X가 한 방향으로만 바뀌어야 한다(G70은 둘 가운데 하나). 깎는 방향은 윤곽을 따라간 방향
 * - D·E 거리는 윤곽에서 시작점 쪽으로 잰다(+ = 시작점 쪽) — 같은 거리만큼 떨어진 곡선(직선은 평행, 원호는 반지름 ± d,
 *   볼록한 모서리는 반지름 d인 호로 잇고 오목한 모서리는 두 요소의 교점까지 자른다)
 * - G7x.1은 오목한 곳(포켓)을 깎지 않고, G7x.2는 첫 포켓부터 G7x.1이 멈춘 자리를 이어 깎는다. 숫자 없는 G7x는 둘을 한 번에
 * 설명서가 정하지 않은 그림(여기서 정함): 층 끝에서 R만큼 45°로 물러나기, 포켓은 바로 위 층의 깎은 구간을 따라 위에서 들어가기,
 * G7x.1이 멈추는 자리 = 윤곽이 시작점 쪽으로 오르다 처음 다시 내려가는 꼭짓점. 다른 NC 해석기 코드를 보지 않고 일반 기하로 짰다.
 *
 * Fanuc 선반 G71·G72 II형(43차, g71Type2)도 같은 층·구간 셈(levelRuns)을 쓴다 — 근거는 FANUC Series 0i-F 선반 조작 설명서(B-64604EN-1/01) 4.2.1·4.2.2절.
 * Siemens CYCLE95(44차, cycle95Rough)는 윤곽 요소·모서리(g7xCorners)·떨어진 곡선(g7xOffset·g7xSide)·점열(g7xPolyline)·단조 검사(polyMonotonic)를 함께 쓰고,
 * 층은 구간(언더컷)마다 다시 고르게 나눈다(설명서가 그렇게 셈 — 아래 설명).
 */
import { cornerCut, cornerElem, cornerIntersections, type CornerElem } from './corner';

/** 윤곽 요소: 직선 또는 원호(중심 cu·cv, 중심각 sweep). 직선이면 cu·cv·sweep은 0 */
export interface G7xEl {
  arc: boolean;
  su: number;
  sv: number;
  eu: number;
  ev: number;
  cu: number;
  cv: number;
  sweep: number;
}

/**
 * 요소 at의 끝(다음 요소와 만나는 모서리)에 넣을 둥글리기(A)·모따기(C)와 그 크기. chamferLeg·chamferHyp는 Siemens 윤곽의 CHR(모서리에서 자르는 길이)·
 * CHF(모따기 선 길이)다(44차 CYCLE95 — corner.ts와 같은 뜻). chamfer(LinuxCNC C)는 같은 크기 둥글리기의 두 접점을 잇는다
 */
export interface G7xCorner {
  at: number;
  kind: 'round' | 'chamfer' | 'chamferLeg' | 'chamferHyp';
  size: number;
}

/** 거친 깎기 이동 하나(rapid = 급속, 아니면 이송) */
export interface G7xMove {
  rapid: boolean;
  u: number;
  v: number;
}

const TAU = Math.PI * 2;
/**
 * 거친 깎기 구간 수 상한(메모리 보호 — 200만 구간이면 힙만 약 700 MB). 쌓이는 이동은 구간마다 넷 안팎이지만 물러남 R0이면 길이 0 이동이 빠져 셋 남짓이라
 * 이동 한도 800만 개보다 먼저 닿을 수 있다. 닿으면 뒤 층을 보지 않으므로 해석기는 구간 경고를 남기고 그 줄에서 읽기를 멈춘다
 */
export const G7X_MAX_RUNS = 2_000_000;
/** 거친 깎기 층 수 안전장치(아주 작은 절입 I가 끝나지 않게). 넘으면 그 뒤 층은 보지 않고 levelCap = true(해석기는 경고하고 다듬질 윤곽으로 간다) */
export const G7X_MAX_LEVELS = 10000;

export function g7xLine(su: number, sv: number, eu: number, ev: number): G7xEl {
  return { arc: false, su, sv, eu, ev, cu: 0, cv: 0, sweep: 0 };
}

const elLen = (e: G7xEl): number => (e.arc ? Math.hypot(e.su - e.cu, e.sv - e.cv) * Math.abs(e.sweep) : Math.hypot(e.eu - e.su, e.ev - e.sv));

const toCorner = (e: G7xEl): CornerElem | null => cornerElem(e.su, e.sv, e.eu, e.ev, e.arc ? { cx: e.cu, cy: e.cv, sweep: e.sweep } : null);

/** 원호 e의 시작에서 점 (qu, qv)까지 진행 방향으로 돈 각(0 ~ 2π) */
function along(e: G7xEl, qu: number, qv: number): number {
  let a = (Math.atan2(qv - e.cv, qu - e.cu) - Math.atan2(e.sv - e.cv, e.su - e.cu)) * Math.sign(e.sweep);
  while (a < -1e-12) a += TAU;
  while (a >= TAU - 1e-12) a -= TAU;
  return Math.max(0, a);
}

/** 원호 e를 시작에서 진행 방향으로 ang만큼 돈 점 */
function arcAt(e: G7xEl, ang: number): [number, number] {
  const r = Math.hypot(e.su - e.cu, e.sv - e.cv);
  const t = Math.atan2(e.sv - e.cv, e.su - e.cu) + Math.sign(e.sweep) * ang;
  return [e.cu + r * Math.cos(t), e.cv + r * Math.sin(t)];
}

/** 629차: 요소들을 따라가며 축 m(0 = u, 1 = v)의 값 at을 처음 지나는 점의 다른 축 값(없으면 null). 원호도 선분으로 나누지 않고 푼다 */
export function g7xCross(els: readonly G7xEl[], m: 0 | 1, at: number): number | null {
  for (const e of els) {
    const [s, t] = m ? [e.sv, e.ev] : [e.su, e.eu];
    if (!e.arc) {
      if (s !== t && (s - at) * (t - at) <= 0) return m ? e.su + ((at - s) / (t - s)) * (e.eu - e.su) : e.sv + ((at - s) / (t - s)) * (e.ev - e.sv);
      continue;
    }
    const r = Math.hypot(e.su - e.cu, e.sv - e.cv);
    const d = at - (m ? e.cv : e.cu);
    if (Math.abs(d) > r * (1 + 1e-12)) continue;
    const h = Math.sqrt(Math.max(0, r * r - d * d));
    let best = Infinity;
    let out = 0;
    for (const w of [h, -h]) {
      const [u, v] = m ? [e.cu + w, at] : [at, e.cv + w];
      const a = along(e, u, v);
      if (a <= Math.abs(e.sweep) + 1e-9 && a < best) [best, out] = [a, m ? u : v];
    }
    if (best < Infinity) return out;
  }
  return null;
}

/** 요소 끝(end) 또는 시작의 단위 접선 */
function tangent(e: G7xEl, end: boolean): [number, number] {
  if (!e.arc) {
    const l = Math.hypot(e.eu - e.su, e.ev - e.sv) || 1;
    return [(e.eu - e.su) / l, (e.ev - e.sv) / l];
  }
  const pu = (end ? e.eu : e.su) - e.cu;
  const pv = (end ? e.ev : e.sv) - e.cv;
  const r = Math.hypot(pu, pv) || 1;
  const s = Math.sign(e.sweep);
  return [(-pv / r) * s, (pu / r) * s];
}

/**
 * 모서리 둥글리기·모따기(A·C)를 넣는다. 둥글리기는 두 요소에 접하는 호, 모따기는 같은 크기 둥글리기의 두 접점을 잇는 직선.
 * 넣지 못한 모서리(값이 앞뒤 요소보다 큼·되돌아감·다음 요소 없음) 수를 failed로 돌려준다(그 모서리는 그대로)
 */
export function g7xCorners(els: readonly G7xEl[], corners: readonly G7xCorner[]): { els: G7xEl[]; failed: number } {
  const out = els.map((e) => ({ ...e }));
  const ins = new Map<number, G7xEl>();
  let failed = 0;
  for (const c of [...corners].sort((a, b) => a.at - b.at)) {
    const A = out[c.at];
    const B = out[c.at + 1];
    const ca = A && toCorner(A);
    const cb = B && toCorner(B);
    if (!A || !B || !ca || !cb || !(c.size > 0) || ins.has(c.at)) {
      failed++;
      continue;
    }
    const r = cornerCut(ca, cb, A.eu, A.ev, c.kind === 'chamferLeg' || c.kind === 'chamferHyp' ? c.kind : 'round', c.size);
    if (!r.ok) {
      if (r.reason !== 'straight') failed++;
      continue;
    }
    if (A.arc) A.sweep = Math.sign(A.sweep) * r.angA;
    A.eu = r.t1[0];
    A.ev = r.t1[1];
    if (B.arc) B.sweep = Math.sign(B.sweep) * (Math.abs(B.sweep) - r.angB);
    B.su = r.t2[0];
    B.sv = r.t2[1];
    const f = r.fillet;
    ins.set(c.at, c.kind === 'round' && f ? { arc: true, su: r.t1[0], sv: r.t1[1], eu: r.t2[0], ev: r.t2[1], cu: f.cx, cv: f.cy, sweep: f.sweep } : g7xLine(r.t1[0], r.t1[1], r.t2[0], r.t2[1]));
  }
  const res: G7xEl[] = [];
  out.forEach((e, i) => {
    if (elLen(e) > 1e-9) res.push(e);
    const x = ins.get(i);
    if (x && elLen(x) > 1e-9) res.push(x);
  });
  return { els: res, failed };
}

/**
 * 윤곽이 축 m(0 = u·Z, 1 = v·X)으로 한 방향으로만 바뀌는지. 바뀌는 방향(±1)을, 오고 가거나 그 축으로 움직이지 않으면 0을 돌려준다.
 * 원호는 그 축의 끝값(u는 중심 각 0·π, v는 ±π/2)에서 나눠 본다. tol 안의 움직임은 보지 않는다
 */
export function g7xMonotonic(els: readonly G7xEl[], m: 0 | 1, tol: number): number {
  let sg = 0;
  const take = (d: number): boolean => {
    if (Math.abs(d) <= tol) return true;
    const s = Math.sign(d);
    if (sg && s !== sg) return false;
    sg = s;
    return true;
  };
  const val = (p: [number, number]): number => p[m];
  for (const e of els) {
    if (!e.arc) {
      if (!take(m === 0 ? e.eu - e.su : e.ev - e.sv)) return 0;
      continue;
    }
    const full = Math.abs(e.sweep);
    const t0 = Math.atan2(e.sv - e.cv, e.su - e.cu);
    const cuts: number[] = [];
    for (const ext of m === 0 ? [0, Math.PI] : [Math.PI / 2, -Math.PI / 2]) {
      let a = (ext - t0) * Math.sign(e.sweep);
      while (a < 0) a += TAU;
      while (a >= TAU) a -= TAU;
      for (; a < full; a += TAU) if (a > 1e-9 && a < full - 1e-9) cuts.push(a);
    }
    cuts.sort((a, b) => a - b);
    let prev: [number, number] = [e.su, e.sv];
    for (const a of [...cuts, full]) {
      const p = a === full ? ([e.eu, e.ev] as [number, number]) : arcAt(e, a);
      if (!take(val(p) - val(prev))) return 0;
      prev = p;
    }
  }
  return sg;
}

/** 요소를 점열(u, v 짝)로. 원호는 maxAngle보다 작은 각으로 나눈다. el·frac = 점마다 그 점이 있는 요소와 요소 안 비율(첫 점은 -1·0) */
export function g7xPolyline(els: readonly G7xEl[], maxAngle: number): { pts: number[]; el: number[]; frac: number[] } {
  const pts: number[] = [];
  const el: number[] = [];
  const frac: number[] = [];
  if (!els.length) return { pts, el, frac };
  pts.push(els[0]!.su, els[0]!.sv);
  el.push(-1);
  frac.push(0);
  els.forEach((e, i) => {
    if (!e.arc) {
      pts.push(e.eu, e.ev);
      el.push(i);
      frac.push(1);
      return;
    }
    const n = Math.max(1, Math.ceil(Math.abs(e.sweep) / maxAngle - 1e-9));
    for (let k = 1; k <= n; k++) {
      const p = k === n ? [e.eu, e.ev] : arcAt(e, (Math.abs(e.sweep) * k) / n);
      pts.push(p[0]!, p[1]!);
      el.push(i);
      frac.push(k / n);
    }
  });
  return { pts, el, frac };
}

/**
 * 시작점 S(u, v)가 윤곽의 어느 쪽인지: 윤곽이 한 방향으로 가는 축 m에 수직인 축 s로 잰 (S − 윤곽)의 넓이 부호(side, 0이면 +1).
 * k = 시작점 쪽 법선을 왼쪽 법선(진행 방향을 반시계로 90° 돌림)의 몇 배로 볼지(±1)
 */
export function g7xSide(els: readonly G7xEl[], S: readonly [number, number], m: 0 | 1): { side: number; k: number } {
  const s = 1 - m;
  const { pts } = g7xPolyline(els, Math.PI / 36);
  let acc = 0;
  for (let i = 0; i + 1 < pts.length / 2; i++) acc += (S[s]! - (pts[i * 2 + s]! + pts[(i + 1) * 2 + s]!) / 2) * Math.abs(pts[(i + 1) * 2 + m]! - pts[i * 2 + m]!);
  const side = Math.sign(acc) || 1;
  const sg = Math.sign(pts[pts.length - 2 + m]! - pts[m]!) || 1;
  return { side, k: side * sg * (m === 0 ? 1 : -1) };
}

/** 점이 요소 위(시작 ~ 끝)인지와 시작에서 그 점까지(직선은 길이, 원호는 각) */
function onEl(e: G7xEl, q: [number, number]): { ok: boolean; at: number } {
  if (!e.arc) {
    const l = Math.hypot(e.eu - e.su, e.ev - e.sv);
    const t = l > 0 ? ((q[0] - e.su) * (e.eu - e.su) + (q[1] - e.sv) * (e.ev - e.sv)) / l : 0;
    const eps = 1e-9 * Math.max(1, l);
    return { ok: t >= -eps && t <= l + eps, at: t };
  }
  const a = along(e, q[0], q[1]);
  return { ok: a <= Math.abs(e.sweep) + 1e-9, at: a };
}

/**
 * 윤곽에서 시작점 쪽(k — g7xSide)으로 거리 d만큼 떨어진 곡선. 직선은 평행, 원호는 같은 중심에 반지름 ± d(점으로 줄면 뺀다).
 * 볼록한 모서리(옮긴 두 요소 사이가 벌어짐)는 원래 모서리를 중심으로 반지름 |d|인 호로 잇고, 오목한 모서리는 교점까지 자른다
 * (교점이 요소 밖이면 두 끝을 직선으로 잇는다)
 */
export function g7xOffset(els: readonly G7xEl[], d: number, k: number): G7xEl[] {
  if (Math.abs(d) < 1e-12) return els.map((e) => ({ ...e }));
  const kd = k * d;
  const moved: { e: G7xEl; at: number }[] = [];
  els.forEach((e, i) => {
    if (!e.arc) {
      const l = Math.hypot(e.eu - e.su, e.ev - e.sv);
      if (l < 1e-12) return;
      const nu = (-(e.ev - e.sv) / l) * kd;
      const nv = ((e.eu - e.su) / l) * kd;
      moved.push({ e: { ...e, su: e.su + nu, sv: e.sv + nv, eu: e.eu + nu, ev: e.ev + nv }, at: i });
      return;
    }
    const r = Math.hypot(e.su - e.cu, e.sv - e.cv);
    const r2 = r - Math.sign(e.sweep) * kd;
    if (!(r2 > 1e-9) || r < 1e-12) return;
    const f = r2 / r;
    moved.push({ e: { ...e, su: e.cu + (e.su - e.cu) * f, sv: e.cv + (e.sv - e.cv) * f, eu: e.cu + (e.eu - e.cu) * f, ev: e.cv + (e.ev - e.cv) * f }, at: i });
  });
  const out: G7xEl[] = [];
  for (let j = 0; j < moved.length; j++) {
    const B = moved[j]!.e;
    const A = out[out.length - 1];
    if (!A) {
      out.push(B);
      continue;
    }
    // 원래 모서리(앞 요소의 끝)
    const P = els[moved[j - 1]!.at]!;
    const pu = P.eu;
    const pv = P.ev;
    const gap = Math.hypot(B.su - A.eu, B.sv - A.ev);
    if (gap < 1e-9 * Math.max(1, Math.abs(d))) {
      B.su = A.eu;
      B.sv = A.ev;
      out.push(B);
      continue;
    }
    const tA = tangent(A, true);
    const tB = tangent(B, false);
    const cr = tA[0] * tB[1] - tA[1] * tB[0];
    const dot = tA[0] * tB[0] + tA[1] * tB[1];
    if (Math.abs(cr) > 1e-9 && cr * kd < 0) {
      // 볼록: 모서리를 도는 호
      let sw = Math.atan2(B.sv - pv, B.su - pu) - Math.atan2(A.ev - pv, A.eu - pu);
      if (cr > 0) while (sw <= 0) sw += TAU;
      else while (sw >= 0) sw -= TAU;
      out.push({ arc: true, su: A.eu, sv: A.ev, eu: B.su, ev: B.sv, cu: pu, cv: pv, sweep: sw });
      out.push(B);
      continue;
    }
    if (Math.abs(cr) > 1e-9 || dot < 0) {
      // 오목: 교점까지 자른다
      const ca = toCorner(A);
      const cb = toCorner(B);
      let best: [number, number] | null = null;
      let bd = Infinity;
      if (ca && cb)
        for (const q of cornerIntersections(ca, cb)) {
          const dd = Math.hypot(q[0] - pu, q[1] - pv);
          if (dd < bd && onEl(A, q).ok && onEl(B, q).ok) {
            bd = dd;
            best = q;
          }
        }
      if (best) {
        if (A.arc) A.sweep = Math.sign(A.sweep) * onEl(A, best).at;
        A.eu = best[0];
        A.ev = best[1];
        if (B.arc) B.sweep = Math.sign(B.sweep) * (Math.abs(B.sweep) - onEl(B, best).at);
        B.su = best[0];
        B.sv = best[1];
        if (elLen(A) < 1e-9) out.pop();
        if (elLen(B) > 1e-9) out.push(B);
        continue;
      }
    }
    out.push(g7xLine(A.eu, A.ev, B.su, B.sv));
    out.push(B);
  }
  return out;
}

/** 요소 el을 비율 frac에서 둘로 나눈다(앞 요소들 + 앞 조각, 뒤 조각 + 뒤 요소들) */
export function g7xSplit(els: readonly G7xEl[], el: number, frac: number): [G7xEl[], G7xEl[]] {
  const a = els.slice(0, el).map((e) => ({ ...e }));
  const b = els.slice(el + 1).map((e) => ({ ...e }));
  const e = els[el];
  if (!e) return [a, b];
  let p: [number, number];
  if (e.arc) p = arcAt(e, Math.abs(e.sweep) * frac);
  else p = [e.su + (e.eu - e.su) * frac, e.sv + (e.ev - e.sv) * frac];
  const head: G7xEl = { ...e, eu: p[0], ev: p[1], sweep: e.sweep * frac };
  const tail: G7xEl = { ...e, su: p[0], sv: p[1], sweep: e.sweep * (1 - frac) };
  if (elLen(head) > 1e-9) a.push(head);
  if (elLen(tail) > 1e-9) b.unshift(tail);
  return [a, b];
}

/**
 * G7x.1이 멈추는 자리: 점열이 단계 축 s에서 시작점 쪽(-dir)으로 오른 뒤 처음 다시 살 쪽(dir)으로 내려가기 시작하는 점의 번호(없으면 -1)
 */
export function g7xRidge(pts: readonly number[], s: 0 | 1, dir: number, tol: number): number {
  let rose = false;
  for (let i = 0; i + 1 < pts.length / 2; i++) {
    const d = (pts[(i + 1) * 2 + s]! - pts[i * 2 + s]!) * dir;
    if (d < -tol) rose = true;
    else if (d > tol && rose) return i;
  }
  return -1;
}

interface Run {
  /** 점열 매개변수(점 번호 + 비율)로 잰 시작·끝 */
  t0: number;
  t1: number;
  /** 깎는 축 좌표의 시작·끝 */
  a: number;
  b: number;
  open: boolean;
  level: number;
  kids: Run[];
}

/**
 * 층과 층마다 살이 있는 구간(g7xRough·g71Type2가 함께 쓴다). 층은 시작점 S에서 I씩, 윤곽의 가장 깊은 점 앞까지(maxLevels까지 — 넘으면 levelCap).
 * 층마다 윤곽이 그 층보다 깊은 구간을 윤곽 차례로 찾는다(part = 1이면 층의 첫 구간만). 윤곽 시작에서 이어지는 구간이 열린 구간(open)이다.
 * 이동을 만드는 구간이 maxRuns를 넘으면 뒤 층은 보지 않고 capped
 */
function levelRuns(
  pts: readonly number[],
  S: readonly [number, number],
  s: 0 | 1,
  dir: number,
  I: number,
  part: 0 | 1 | 2,
  maxLevels: number,
  maxRuns: number,
): { levels: number[]; runs: Run[][]; levelCap: boolean; capped: boolean; tol: number; tdir: number } {
  const c = (1 - s) as 0 | 1;
  const n = pts.length / 2;
  let capped = false;
  let ext = 0;
  let deepest = -Infinity;
  for (let i = 0; i < n; i++) {
    deepest = Math.max(deepest, pts[i * 2 + s]! * dir);
    ext = Math.max(ext, Math.abs(pts[i * 2]!), Math.abs(pts[i * 2 + 1]!));
  }
  const tol = 1e-9 * Math.max(1, ext, Math.abs(S[0]), Math.abs(S[1]));
  const c0 = pts[c]!;
  const tdir = Math.sign(pts[(n - 1) * 2 + c]! - c0) || 1;
  const cAt = (t: number): number => {
    const i = Math.min(n - 2, Math.floor(t));
    const f = t - i;
    return pts[i * 2 + c]! + (pts[(i + 1) * 2 + c]! - pts[i * 2 + c]!) * f;
  };
  const levels: number[] = [];
  for (let k = 1; k <= maxLevels; k++) {
    const lev = S[s]! + dir * k * I;
    if (lev * dir >= deepest - tol) break;
    levels.push(lev);
  }
  // 층 안전장치에 닿았는지(층은 k마다 단조라 다음 층 하나만 본다)
  const levelCap = (S[s]! + dir * (maxLevels + 1) * I) * dir < deepest - tol;
  // 층마다 살이 있는 구간(.1은 층의 첫 구간만 쓴다)
  let runCount = 0;
  const runs: Run[][] = levels.map((lev, li) => {
    const out: Run[] = [];
    if (runCount > maxRuns) {
      capped = true;
      return out;
    }
    const f = (i: number): number => (pts[i * 2 + s]! - lev) * dir;
    let t0 = -1;
    if (f(0) > tol) t0 = 0;
    for (let i = 0; i + 1 < n; i++) {
      const fa = f(i);
      const fb = f(i + 1);
      const ia = fa > tol;
      const ib = fb > tol;
      if (ia === ib) continue;
      const fr = fa !== fb ? Math.min(1, Math.max(0, fa / (fa - fb))) : 0;
      if (ib) t0 = i + fr;
      else if (t0 >= 0) {
        out.push(mkRun(t0, i + fr, li));
        t0 = -1;
        if (part === 1) break;
      }
    }
    if (t0 >= 0) out.push(mkRun(t0, n - 1, li));
    out.forEach((r, k) => {
      if (r.open ? k === 0 && part !== 2 : part !== 1) runCount++;
    });
    return out;
  });
  function mkRun(t0: number, t1: number, level: number): Run {
    const a = cAt(t0);
    return { t0, t1, a, b: cAt(t1), open: Math.abs(a - c0) <= tol * 100, level, kids: [] };
  }
  return { levels, runs, levelCap, capped, tol, tdir };
}

/** 포켓 구간(열리지 않은 구간)을 바로 위 층에서 품는 구간 아래에 두어 나무로: 위 층이 열린 구간이거나 없으면 뿌리 */
function pocketTree(runs: readonly Run[][]): { roots: Run[]; pockets: boolean } {
  const roots: Run[] = [];
  let pockets = false;
  runs.forEach((list, li) => {
    for (const r of list) {
      if (r.open) continue;
      pockets = true;
      const parent = li > 0 ? runs[li - 1]!.find((p) => p.t0 <= r.t0 + 1e-9 && r.t1 <= p.t1 + 1e-9) : undefined;
      if (!parent || parent.open) roots.push(r);
      else parent.kids.push(r);
    }
  });
  return { roots, pockets };
}

/**
 * 거친 깎기 층. pts = 떨어진 윤곽의 점열, S = 시작점(u, v), s = 단계 축(G71은 1·X, G72는 0·Z), dir = 시작점에서 살 쪽으로 가는 단계 방향(±1),
 * I = 절입(> 0), R = 물러남, part = 0(전부)·1(.1 — 포켓 빼고)·2(.2 — 포켓만).
 * 층은 시작점에서 I씩, 윤곽의 가장 깊은 점 앞까지. 층마다 살이 있는 구간(윤곽이 그 층보다 깊은 곳)을 찾아,
 * 시작점 쪽으로 열린 구간(윤곽 시작에서 이어짐)은 시작 자리에서 급속으로 층에 들어가 구간 끝까지 이송하고 R만큼 45°로 물러나 시작 자리로 돌아온다.
 * 포켓 구간은 열린 구간을 다 깎은 뒤, 바로 위 층에서 그 구간을 품는 구간(깎은 곳)의 R 위를 따라 들어가 깎는다(깊이 우선).
 * 포켓을 깎았으면 시작점 단계로 올라가 시작 자리로 돌아온다.
 * emit을 주면 이동을 모으지 않고 차례대로 넘긴다(false를 돌려주면 거기서 멈춘다 — 이동을 쌓는 쪽이 자리가 있는지 안다. 길이 0 이동은 쌓이지 않으므로 여기서 세어 멈추면 안 된다).
 * maxRuns = 메모리 보호: 층이 많고 윤곽이 톱니처럼 오르내리면 구간이 아주 많다. 이 part에서 이동을 만드는 구간(.1은 열린 구간, .2는 포켓)이 이 수를 넘으면
 * 뒤 층은 보지 않고 capped = true. maxLevels를 넘는 층이 남았으면 levelCap = true(그 층들은 깎지 않는다)
 */
export function g7xRough(
  pts: readonly number[],
  S: readonly [number, number],
  s: 0 | 1,
  dir: number,
  I: number,
  R: number,
  part: 0 | 1 | 2,
  maxLevels = G7X_MAX_LEVELS,
  emit?: (rapid: boolean, u: number, v: number) => boolean,
  maxRuns = G7X_MAX_RUNS,
): { moves: G7xMove[]; pockets: boolean; levels: number; capped: boolean; levelCap: boolean } {
  const c = (1 - s) as 0 | 1;
  const n = pts.length / 2;
  const moves: G7xMove[] = [];
  if (n < 2 || !(I > 0)) return { moves, pockets: false, levels: 0, capped: false, levelCap: false };
  let stopped = false;
  const { levels, runs, levelCap, capped, tdir } = levelRuns(pts, S, s, dir, I, part, maxLevels, maxRuns);
  const up = -dir;
  const at = (lev: number, cv: number): [number, number] => (s === 1 ? [cv, lev] : [lev, cv]);
  let last = { u: S[0], v: S[1] };
  const go = (rapid: boolean, p: [number, number]): void => {
    if (stopped) return;
    last = { u: p[0], v: p[1] };
    if (!emit) moves.push({ rapid, u: p[0], v: p[1] });
    else if (!emit(rapid, p[0], p[1])) stopped = true;
  };
  // 열린 구간(.1)
  if (part !== 2)
    runs.forEach((list, li) => {
      const r = list[0];
      if (!r?.open) return;
      const lev = levels[li]!;
      go(true, at(lev, S[c]!));
      go(false, at(lev, r.b));
      go(false, at(lev + up * R, r.b - tdir * R));
      go(true, at(lev + up * R, S[c]!));
    });
  // 포켓 구간(.2): 바로 위 층에서 품는 구간 아래에 둔다
  const { roots, pockets } = pocketTree(runs);
  if (part !== 1 && roots.length && !stopped) {
    // 깊이 우선으로 돌며 이동을 낸다. 포켓은 층 수만큼 겹치므로(1만 층 가까이면 재귀는 스택을 넘긴다) 갈 구간을 배열에 쌓고, 뒤에서 꺼내니 뒤집어 넣어 앞 구간부터 간다
    const stack = roots.sort((x, y) => x.t0 - y.t0 || x.level - y.level).reverse();
    let cur = last;
    const goC = (rapid: boolean, p: [number, number]): void => {
      go(rapid, p);
      cur = { u: p[0], v: p[1] };
    };
    while (stack.length && !stopped) {
      const r = stack.pop()!;
      const lev = levels[r.level]!;
      const cl = r.level === 0 ? S[s]! : levels[r.level - 1]! + up * R;
      const cc = s === 1 ? cur.u : cur.v;
      goC(true, at(cl, cc));
      goC(true, at(cl, r.a));
      goC(false, at(lev, r.a));
      goC(false, at(lev, r.b));
      goC(false, at(lev + up * R, r.b - tdir * R));
      for (let i = r.kids.length - 1; i >= 0; i--) stack.push(r.kids[i]!);
    }
    goC(true, at(S[s]!, s === 1 ? cur.u : cur.v));
    goC(true, at(S[s]!, S[c]!));
  }
  return { moves, pockets: pockets && part !== 1, levels: levels.length, capped, levelCap };
}

/** 점열이 축 m으로 한 방향으로만 바뀌는지(±1, 오고 가면 0 — tol 안의 움직임은 보지 않음). Fanuc G71·G72 II형의 단조 검사 */
export function polyMonotonic(pts: readonly number[], m: 0 | 1, tol: number): number {
  let sg = 0;
  for (let i = 0; i + 1 < pts.length / 2; i++) {
    const d = pts[(i + 1) * 2 + m]! - pts[i * 2 + m]!;
    if (Math.abs(d) <= tol) continue;
    if (sg && Math.sign(d) !== sg) return 0;
    sg = Math.sign(d);
  }
  return sg || 1;
}

/**
 * Fanuc 선반 G71·G72 II형 거친 깎기(43차 — FANUC Series 0i-F 선반 조작 설명서 B-64604EN-1/01 4.2.1절 52~65쪽·4.2.2절 66~69쪽).
 * pts·S·s·dir·D(Δd 절입)·E(e 물러남)·emit·maxLevels·maxRuns는 g7xRough와 같다(층과 구간도 같은 셈 — levelRuns).
 * 설명서에서 온 것: 층마다 절삭 축으로 깎은 뒤 공구가 윤곽을 따라 깎고 이송으로 물러난다(4.2.1 (3), 그림 (i) — 깊이 Δd만큼),
 * 윤곽이 절삭 축과 나란해지면 거기서 단계 축으로 물러나기 시작한다(0i-F와 0i-C의 차이를 적은 주 — 매개변수 5108#0 = 0),
 * 포켓은 시작점에서 가까운 것부터 하나씩 끝까지 깎는다(주의 1), 거친 깎기가 끝나면 시작점으로 돌아간다(4.2.1 (5) — 다듬질 윤곽은 부른 쪽이 그린다).
 * 여기서 정한 것(설명서는 그림으로만 보임): 따라 깎는 끝은 앞 층 높이(첫 층은 시작점 높이), 물러나는 방향은 단계 축(시작점 쪽),
 * 포켓 구간은 g7xRough처럼 바로 위 층의 깎은 곳을 따라 E 위에서 그 층으로 이송해 들어간다(설명서 그림 (o)의 점 D·간격 g — 매개변수 5134 — 는 쓰지 않음).
 * 이동끼리 옮겨 갈 때 지금보다 높은 곳(시작점 쪽)으로 가면 단계 축 먼저, 낮은 곳으로 가면 절삭 축 먼저 급속으로 간다(깎은 곳 위로만 지나게)
 */
export function g71Type2(
  pts: readonly number[],
  S: readonly [number, number],
  s: 0 | 1,
  dir: number,
  D: number,
  E: number,
  maxLevels = G7X_MAX_LEVELS,
  emit?: (rapid: boolean, u: number, v: number) => boolean,
  maxRuns = G7X_MAX_RUNS,
): { moves: G7xMove[]; pockets: boolean; levels: number; capped: boolean; levelCap: boolean } {
  const c = (1 - s) as 0 | 1;
  const n = pts.length / 2;
  const moves: G7xMove[] = [];
  if (n < 2 || !(D > 0)) return { moves, pockets: false, levels: 0, capped: false, levelCap: false };
  const { levels, runs, levelCap, capped, tol } = levelRuns(pts, S, s, dir, D, 0, maxLevels, maxRuns);
  const up = -dir;
  const at = (lev: number, cv: number): [number, number] => (s === 1 ? [cv, lev] : [lev, cv]);
  let stopped = false;
  const cur: [number, number] = [S[0], S[1]];
  const go = (rapid: boolean, p: [number, number]): void => {
    if (stopped) return;
    cur[0] = p[0];
    cur[1] = p[1];
    if (!emit) moves.push({ rapid, u: p[0], v: p[1] });
    else if (!emit(rapid, p[0], p[1])) stopped = true;
  };
  /** 급속으로 (lev, cv)까지: 높은 곳으로는 단계 축 먼저, 낮은 곳으로는 절삭 축 먼저 */
  const moveTo = (lev: number, cv: number): void => {
    if (up * (lev - cur[s]) > tol) {
      go(true, at(lev, cur[c]));
      go(true, at(lev, cv));
    } else {
      go(true, at(cur[s], cv));
      go(true, at(lev, cv));
    }
  };
  /** 구간 끝(t1 — 윤곽이 층을 지나 올라가는 자리)에서 윤곽을 따라 높이 prev까지 깎아 오른다. 윤곽이 절삭 축과 나란해지거나 다시 깊어지면 멈춘다 */
  const climb = (t1: number, prev: number): void => {
    for (let i = Math.floor(t1) + 1; i < n && !stopped; i++) {
      const qs = pts[i * 2 + s]!;
      const qc = pts[i * 2 + c]!;
      const ds = qs - cur[s];
      if (Math.abs(ds) <= tol) {
        if (Math.abs(qc - cur[c]) <= tol) continue;
        break;
      }
      if (dir * ds > 0) break;
      if (up * (qs - prev) >= -tol) {
        go(false, at(prev, cur[c] + ((qc - cur[c]) * (prev - cur[s])) / ds));
        break;
      }
      go(false, at(qs, qc));
    }
  };
  const prevOf = (li: number): number => (li === 0 ? S[s]! : levels[li - 1]!);
  /** 한 구간: 층에서 b까지 깎고, 윤곽을 따라 앞 층 높이까지 깎아 오른 뒤 E만큼 단계 축으로 물러난다 */
  const cut = (r: Run): void => {
    const lev = levels[r.level]!;
    go(false, at(lev, r.b));
    climb(r.t1, prevOf(r.level));
    go(false, at(cur[s] + up * E, cur[c]));
  };
  // 열린 구간(시작점 쪽 — 시작점에서 가장 가까운 "포켓"): 층마다 시작 자리에서 들어간다
  runs.forEach((list, li) => {
    const r = list[0];
    if (!r?.open || stopped) return;
    moveTo(levels[li]!, S[c]!);
    cut(r);
  });
  // 포켓: 시작점에서 가까운 차례로 하나씩, 깊이 우선(g7xRough와 같은 나무). 바로 위 층의 깎은 곳을 따라 E 위에서 그 층으로 이송해 들어간다
  const { roots, pockets } = pocketTree(runs);
  const stack = roots.sort((x, y) => x.t0 - y.t0 || x.level - y.level).reverse();
  while (stack.length && !stopped) {
    const r = stack.pop()!;
    moveTo(prevOf(r.level) + (r.level === 0 ? 0 : up * E), r.a);
    go(false, at(levels[r.level]!, r.a));
    cut(r);
    for (let i = r.kids.length - 1; i >= 0; i--) stack.push(r.kids[i]!);
  }
  // 시작점으로 돌아간다(설명서 4.2.1 (5))
  moveTo(S[s]!, S[c]!);
  return { moves, pockets, levels: levels.length, capped, levelCap };
}

/** CYCLE95 거친 깎기 이동 꼴: 0 = 급속, 1 = 거친 깎기 이송(FF1), 2 = 언더컷에 윤곽을 따라 들어가는 이송(FF2) */
export type C95Kind = 0 | 1 | 2;

/**
 * Siemens CYCLE95 거친 깎기(44차 — SINUMERIK 840D sl/840D/840Di sl/840Di/810D 사이클 프로그래밍 설명서 6FC5398-3BP20-0BA0, 2006-11, 4.5절 309~322쪽).
 * 방향 잡은 2차원 좌표: p = 깎아 나가는 축(커지는 쪽으로 깎음), q = 절입 깊이(커지는 쪽이 살 안). pts = 다듬질 여유를 더한 윤곽 점열(p가 줄지 않음 —
 * 걸친 윤곽은 부르는 쪽이 거른다), top = 가장 얕은 깊이(블랭크 겉), p0 = 시작 자리의 p(윤곽 시작에서 _VRT 앞), mid = 최대 절입, vrt = 물러남(_VRT).
 * 시작 자리 (p0, top − vrt)에서 시작해 거기로 돌아온다. 설명서에서 온 것(313~316쪽):
 * - 첫 구간: 블랭크 겉에서 윤곽 시작 깊이까지를 MID 이하의 같은 절입으로 나눈 층(316쪽 보기: 39 mm를 MID 5로 8번 4.875 mm — 마지막 층이 윤곽 시작 깊이).
 *   층마다 시작 자리에서 G0으로 들어가 축과 나란히 FF1로 윤곽과 만나는 자리까지, 윤곽을 따라 앞 층 깊이까지 FF1로 깎아 오르고(남는 모서리 없음 — 316쪽),
 *   _VRT만큼 두 축으로 물러나 G0으로 돌아온다
 * - 언더컷(윤곽이 다시 깊어지는 곳)은 구간마다 절입을 새로 고르게 나눈다(316쪽: 구간 2는 36 mm를 8번 4.5 mm, 구간 3은 7 mm를 2번 3.5 mm — 구간 위는 그 언더컷을
 *   가르는 봉우리 깊이, 바닥은 그 구간 첫 골의 바닥). 층마다 축 하나씩 G0으로 다가가 윤곽을 따라 FF2로 들어가고(313쪽), 축과 나란히 FF1, 앞 층까지 깎아 오르고 물러난다
 * - 거친 깎기가 끝나면 시작 자리로 축 하나씩 돌아간다
 * 여기서 정한 것(설명서는 그림으로만): 물러남은 FF1로 두 축 _VRT, 언더컷 층 사이는 물러난 높이에서 축과 나란히 G0으로 다음에 붙을 자리 위로 가 _VRT 위에서
 * FF2로 윤곽에 붙음(설명서의 "사이클 안 안전 거리"는 _VRT로 봄), 앞 층까지 깎아 오르다 윤곽이 다시 깊어지면 거기서 멈춤, 구간 차례 = 윤곽 차례(깊이 우선).
 * emit이 false를 돌려주면 멈춘다. 층이 maxLevels를 넘으면 그 뒤 층·구간은 보지 않고 levelCap
 */
export function cycle95Rough(
  pts: readonly number[],
  top: number,
  p0: number,
  mid: number,
  vrt: number,
  emit: (kind: C95Kind, p: number, q: number) => boolean,
  maxLevels = G7X_MAX_LEVELS,
): { levels: number; sections: number; levelCap: boolean } {
  const n = pts.length / 2;
  const out = { levels: 0, sections: 0, levelCap: false };
  if (n < 2 || !(mid > 0)) return out;
  const P = (i: number): number => pts[i * 2]!;
  const Q = (i: number): number => pts[i * 2 + 1]!;
  let ext = Math.max(1, Math.abs(top), Math.abs(p0), Math.abs(vrt));
  for (let i = 0; i < n; i++) ext = Math.max(ext, Math.abs(P(i)), Math.abs(Q(i)));
  const tol = 1e-9 * ext;
  let cp = p0;
  let cq = top - vrt;
  let stopped = false;
  const go = (k: C95Kind, p: number, q: number): void => {
    if (stopped || (Math.abs(p - cp) <= tol && Math.abs(q - cq) <= tol)) return;
    cp = p;
    cq = q;
    if (!emit(k, p, q)) stopped = true;
  };
  /** 매개변수 t(점 번호 + 비율)의 점 */
  const at = (t: number): [number, number] => {
    const i = Math.min(n - 2, Math.floor(t));
    const f = t - i;
    return [P(i) + (P(i + 1) - P(i)) * f, Q(i) + (Q(i + 1) - Q(i)) * f];
  };
  /** t0부터 처음으로 깊이 L에 닿는 자리(내려가는 벽). 없으면 -1 */
  const down = (t0: number, L: number): number => {
    let qa = at(t0)[1];
    if (qa >= L - tol) return t0;
    let ta = t0;
    for (let i = Math.floor(t0); i + 1 < n; i++) {
      const qb = Q(i + 1);
      if (qb >= L - tol) return ta + (i + 1 - ta) * Math.min(1, Math.max(0, qb !== qa ? (L - qa) / (qb - qa) : 1));
      ta = i + 1;
      qa = qb;
    }
    return -1;
  };
  /** t0 뒤 처음으로 윤곽이 깊이 L보다 얕아지는 자리(오르는 벽의 깊이 L인 점). 없으면 윤곽 끝 */
  const rise = (t0: number, L: number): number => {
    let qa = at(t0)[1];
    let ta = t0;
    for (let i = Math.floor(t0); i + 1 < n; i++) {
      const qb = Q(i + 1);
      if (qb < L - tol) return ta + (i + 1 - ta) * Math.min(1, Math.max(0, (qa - L) / (qa - qb)));
      ta = i + 1;
      qa = qb;
    }
    return n - 1;
  };
  /** 지금 자리(윤곽 위 t)에서 윤곽을 따라 깊이 lp까지 FF1로 깎아 오른다. 윤곽이 다시 깊어지면 거기서 멈춘다 */
  const climb = (t: number, lp: number): void => {
    for (let i = Math.floor(t) + 1; i < n && !stopped; i++) {
      if (cq <= lp + tol) return;
      const qp = Q(i);
      if (qp > cq + tol) return;
      if (qp < lp) {
        go(1, cp + ((P(i) - cp) * (cq - lp)) / (cq - qp), lp);
        return;
      }
      go(1, P(i), qp);
    }
  };
  /** 축 하나씩 G0으로: 얕은 쪽으로는 깊이 먼저, 깊은 쪽으로는 p 먼저(깎은 곳 위로만 지나게) */
  const moveTo = (p: number, q: number): void => {
    if (q < cq - tol) {
      go(0, cp, q);
      go(0, p, q);
    } else {
      go(0, p, cq);
      go(0, p, q);
    }
  };
  type Sec = { tl: number; a: number; root: boolean };
  let budget = maxLevels;
  const stack: Sec[] = [{ tl: 0, a: top, root: true }];
  while (stack.length && !stopped && !out.levelCap) {
    const sec = stack.pop()!;
    const a = sec.a;
    // 이 구간 첫 골의 바닥: 첫 구간은 윤곽 시작 깊이, 언더컷은 봉우리에서 깊어지기를 멈추는 데까지
    let tb = sec.tl;
    let b = Q(tb);
    if (!sec.root)
      while (tb + 1 < n && Q(tb + 1) >= Q(tb) - tol) {
        tb++;
        b = Math.max(b, Q(tb));
      }
    const nL = b - a > tol ? Math.max(1, Math.ceil((b - a) / mid - 1e-9)) : 0;
    const take = Math.min(nL, budget);
    if (take < nL) out.levelCap = true;
    budget -= take;
    out.levels += take;
    if (take > 0) out.sections++;
    let prev = a;
    let entry = sec.tl;
    for (let k = 1; k <= take && !stopped; k++) {
      const L = k === nL ? b : a + ((b - a) * k) / nL;
      let r: number;
      let back: number;
      if (sec.root) {
        go(0, p0, L);
        r = rise(0, L);
        back = p0;
      } else {
        // 앞 층에서 윤곽에 붙은 자리 위로 다가가 윤곽을 따라 이 층까지 들어간다(FF2)
        const E = at(entry);
        moveTo(E[0], E[1] - vrt);
        go(2, E[0], E[1]);
        const d = down(entry, L);
        if (d < 0) break;
        for (let i = Math.floor(entry) + 1; i < d - 1e-12 && !stopped; i++) go(2, P(i), Q(i));
        const D = at(d);
        go(2, D[0], L);
        r = rise(d, L);
        entry = d;
        back = D[0];
      }
      go(1, at(r)[0], L);
      climb(r, prev);
      go(1, cp - vrt, cq - vrt);
      go(0, back, cq);
      prev = L;
    }
    // 이 구간 안의 언더컷: 첫 골 뒤 윤곽이 지금까지 가장 얕은 깊이(봉우리)에서 다시 깊어지는 곳마다 하나(그 봉우리가 구간 위)
    const kids: Sec[] = [];
    let m = b;
    let j = tb;
    while (j + 1 < n) {
      const qn = Q(j + 1);
      if (!sec.root && qn <= a + tol) break;
      if (qn > m + tol && Q(j) <= m + tol) {
        kids.push({ tl: j, a: Q(j), root: false });
        let e = j + 1;
        while (e < n && Q(e) > Q(j) + tol) e++;
        if (e >= n) break;
        m = Math.min(m, Q(e));
        j = e;
        continue;
      }
      j++;
      m = Math.min(m, Q(j));
    }
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]!);
  }
  // 시작 자리로 축 하나씩(313쪽)
  moveTo(p0, top - vrt);
  return out;
}
