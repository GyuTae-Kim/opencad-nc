/**
 * 637차: 깎은 면의 이론 거칠기 — 날의 둥근 끝이 한 번에 나아가는 거리마다 남기는 골의 높이(순수 셈 — 선반은 finish-turn.ts, 밀링은 finish-mill.ts, 화면은 app/finish-ui.ts).
 *
 * 골은 이웃한 두 자리의 원이 만나는 점에서, 두 원에 함께 닿는 면까지의 거리다. 식을 줄여 쓰지 않는다(이송이 작으면 s² ÷ 8r과 같다).
 *
 * | 면 | 원의 반지름 r | 이웃한 자리의 거리 |
 * |---|---|---|
 * | 선반의 바깥지름 · 안지름 · 앞면 · 테이퍼 · 원호 | 노즈 R | 한 바퀴의 이송(길을 따라 잰 것) |
 * | 밀링의 벽 | 공구의 반지름 | 날 하나의 이송 |
 * | V날의 옆면(모따기) | 남은 면의 가장 낮은 데를 깎는 자리의 반지름 | 날 하나의 이송(두 원뿔이 만나는 쌍곡선, coneRidge) |
 * | 볼로 깎은 면 | 볼의 반지름 | 옆 폭(면을 따라 잰 것)과 날 하나의 이송이 함께: √(폭² + 이송²) |
 * | 불 노즈의 바닥과 기운 면 | 코너 R | 옆 폭에서 평평한 데를 뺀 것 · 날 하나의 이송 |
 *
 * 원호를 도는 길에서는 이송이 공구 중심의 길을 따라 잰 것이라, 오목한 면에서는 겉의 간격이 벌어지고 볼록한 면에서는 좁아진다(ridge의 rho).
 *
 * **Ra**는 이론 골에서 바로 나오지 않는다. 골이 포물선이면 Ra = 4 ÷ (9√3) × Rz다(손셈: 가운데 선은 골의 1/3 높이). 약 Rz ÷ 3.9. 실제의 면은 Rz ÷ 4 ~ 7이라 화면은 늘 「약」을 붙인다.
 * 떨림 · 닳은 날 · 재질 · 구성 인선 · 날마다의 높이 차이로 실제는 이보다 거칠다.
 */

/** Ra ÷ Rz(골이 포물선일 때) */
export const RA_OF_RZ = 4 / (9 * Math.sqrt(3));

/**
 * 반지름 r인 원이 s만큼씩 나아가며 남기는 골의 높이. 원이 서로 닿지 않으면 Infinity.
 * rho = 중심이 도는 원호의 반지름: 0 곧은 길, + 볼록한 면(공구가 원호의 바깥), − 오목한 면(공구가 안)
 */
export function ridge(r: number, s: number, rho = 0): number {
  if (!(s > 0)) return 0;
  if (!rho) {
    const q = r * r - (s * s) / 4;
    return q > 0 ? r - Math.sqrt(q) : Infinity;
  }
  const c = Math.abs(rho);
  const half = c * Math.sin(Math.min(Math.PI / 2, s / (2 * c)));
  const q = r * r - half * half;
  if (!(q > 0)) return Infinity;
  // 두 중심의 가운데에서 원호의 중심까지, 거기서 두 원이 만나는 점까지
  const mid = c * Math.cos(Math.min(Math.PI / 2, s / (2 * c)));
  return rho > 0 ? Math.max(0, mid - Math.sqrt(q) - (c - r)) : Math.max(0, c + r - mid - Math.sqrt(q));
}

/**
 * 662차: 불 노즈의 옆 골이 이송 때문에 더 높아지는 만큼. 골의 꼭대기는 날의 평평한 데(반지름 flat)에서 out만큼 나간 선이고, 날과 날의 가운데(s ÷ 2)에서는 축에서 √((flat + out)² + (s ÷ 2)²)만큼 떨어져 그 높이의 코너까지 올라간다.
 * 637차는 이 오름을 꼭대기에서 맞댄 원(반지름 (flat + out) × rc ÷ out)으로 보았다. 그 원은 날이 휜 만큼의 둘째 항을 빠뜨려 늘 낮게 나온다: 옆 골이 얕고 이송이 클수록 크게(지름 4 · R0.5 · 겹침 2.95 · 날 하나에 0.3이면 1.048 µm를 0.994로,
 * 평평한 데끼리 꼭 맞닿는 폭에서는 0으로). up = 면이 위를 보는 몫(수평이면 1).
 * 반지름 c의 원호를 도는 길의 꼭대기가 원호의 가운데에서 wide × c만큼 떨어졌으면, 날과 날의 가운데는 √(wide) × s ÷ 2만큼 비킨 것과 같다(코사인 법칙: 4c · wide · c · sin²(s ÷ 4c))
 */
function noseRidge(rc: number, { flat, out, up, wide }: NonNullable<FinishSpot['nose']>, s: number): number {
  const u = Math.hypot(flat + out, (s / 2) * Math.sqrt(wide)) - flat;
  return u < rc ? (Math.sqrt(rc * rc - out * out) - Math.sqrt(rc * rc - u * u)) * up : Infinity;
}

/**
 * 639차: 원뿔(V날)이 s만큼씩 나아가며 남기는 골. 두 원뿔이 만나는 선은 쌍곡선이라, 살이 시작하는 데(축에서 r만큼 떨어진 선)에서 가장 높고 위로 갈수록 낮아진다. 축에 직교하게 잰 값이므로 비탈에 직교한 높이는 반각의 코사인을 곱한다.
 * rho는 ridge와 같다
 */
export function coneRidge(r: number, s: number, rho = 0): number {
  if (!(s > 0)) return 0;
  if (!rho) return Math.hypot(r, s / 2) - r;
  const c = Math.abs(rho);
  const a = Math.min(Math.PI / 2, s / (2 * c));
  return Math.max(0, Math.hypot(r + (rho < 0 ? 1 : -1) * c * (1 - Math.cos(a)), c * Math.sin(a)) - r);
}

/** 어떤 면인가 */
export type FinishKind = 'od' | 'id' | 'face' | 'taper' | 'arc' | 'wall' | 'floor' | 'ball' | 'side' | 'chamfer';
/** 셈하지 못한 까닭 */
export type FinishLack =
  | 'sharp' | 'wide' | 'drill' | 'thread' | 'edge' | 'live'
  | 'spin' | 'feed' | 'teeth' | 'size'
  | 'flat' | 'ramp' | 'gap' | 'cone' | 'tilt';

/** 남은 면의 한 자리 */
export interface FinishSpot {
  move: number;
  what: FinishKind;
  /** 날 끝의 반지름(벽은 공구의 반지름, 불 노즈는 코너 R) */
  r: number;
  /** 한 번에 나아가는 거리(선반은 한 바퀴, 밀링은 날 하나) */
  s: number;
  rho: number;
  /** 이웃한 길까지의 거리(면을 따라 잰 것, 불 노즈는 평평한 데를 뺀 것). 없으면 0 */
  p: number;
  /** 이웃한 길의 날 반지름과, 가로지르는 길이 깎아 낸 만큼(오목한 면이라 더 높으면 음수) */
  r2: number;
  cut: number;
  /** 나아가는 쪽으로 자른 원의 반지름(볼은 r) */
  along: number;
  /** 639차: 원뿔의 옆면이면 반각의 코사인(coneRidge에 곱한다) */
  lean?: number;
  /** 662차: 불 노즈의 옆 골이면 평평한 데의 반지름과, 골의 꼭대기가 거기서 더 나간 거리, 그 면이 위를 보는 몫, 도는 길의 바깥이라 날 사이가 벌어지는 배(noseRidge) */
  nose?: { flat: number; out: number; up: number; wide: number };
  h: number;
  /** 654차: 다른 길이 골의 꼭대기를 깎고 지난 데가 있다. 남은 골은 h보다 높지 않다 */
  most?: true;
  at: [number, number, number];
}

/** 이웃한 두 원(반지름 r1 · r2, 거리 p)이 만나는 점에서 함께 닿는 선까지. 만나지 않으면 Infinity, 하나가 다른 것에 들면 0 */
export function cusp(r1: number, r2: number, p: number): number {
  if (!(p > 0)) return 0;
  // 첫 원의 중심에서 만나는 점까지: 잇는 선을 따라 x, 직교해 y
  const x = (p * p + r1 * r1 - r2 * r2) / (2 * p);
  const y2 = r1 * r1 - x * x;
  if (Math.abs(r1 - r2) >= p) return 0;
  if (!(y2 > 0)) return Infinity;
  const sin = (r1 - r2) / p;
  return r1 - (x * sin + Math.sqrt(y2) * Math.sqrt(1 - sin * sin));
}

/** 나아가는 거리를 times배로 했을 때의 높이 */
export function heightAt(t: Pick<FinishSpot, 'r' | 's' | 'rho' | 'p' | 'r2' | 'cut' | 'along' | 'lean' | 'nose'>, times = 1): number {
  const s = t.s * times;
  if (t.lean) return coneRidge(t.along, s, t.rho) * t.lean;
  if (!t.p) return ridge(t.along, s, t.rho);
  // 같은 볼이면 이웃한 네 자리의 가운데가 가장 높다. 길이 면을 따라 휘면 그만큼 벌어지거나 좁아진다
  const bent = s * Math.sqrt(Math.max(0, 1 - (t.rho && t.r / t.rho)));
  const h = t.r === t.r2 && t.along === t.r ? ridge(t.r, Math.hypot(t.p, bent)) : cusp(t.r, t.r2, t.p) + (t.nose ? noseRidge(t.r, t.nose, bent) : ridge(t.along, bent));
  return Math.max(0, h - t.cut);
}
/** 높이가 most를 넘지 않는 가장 큰 배수(1까지). 이송을 줄여도 되지 않으면 0 */
export function timesFor(t: FinishSpot, most: number): number {
  // 선반에서 다른 길이 골의 꼭대기를 깎고 지났으면 h가 그 이송의 골보다 낮다(654차)
  if ((t.most && t.h <= most) || heightAt(t) <= most) return 1;
  if (heightAt(t, 1e-6) > most) return 0;
  let [lo, hi] = [0, 1];
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (heightAt(t, mid) <= most) lo = mid;
    else hi = mid;
  }
  return lo;
}
/** 이송은 그대로 두고 옆 폭만 바꿀 때, 높이가 most인 폭(이송만으로 넘으면 0) */
export function stepFor(t: FinishSpot, most: number): number {
  if (!t.p || heightAt({ ...t, p: 0, cut: 0 }) > most) return 0;
  let [lo, hi] = [0, t.p];
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (heightAt({ ...t, p: mid }) <= most) lo = mid;
    else hi = mid;
  }
  return lo;
}

export interface FinishResult {
  /** 이동마다, 면의 종류마다 가장 거친 자리(거친 것부터). 한 이동이 바닥과 옆을 함께 남기면 고치는 법이 다르다 */
  spots: Map<number, FinishSpot[]>;
  /** 까닭마다: 이동 → 그 자리 */
  lacks: Map<FinishLack, Set<number>>;
}
export const noFinish = (): FinishResult => ({ spots: new Map(), lacks: new Map() });
export function addSpot(out: FinishResult, t: FinishSpot): void {
  const had = out.spots.get(t.move);
  if (!had) return void out.spots.set(t.move, [t]);
  const own = had.find((x) => x.what === t.what);
  if (!own) had.push(t);
  else {
    if (t.most) own.most = true;
    if (!(t.h > own.h)) return;
    Object.assign(own, t);
  }
  had.sort((a, b) => b.h - a.h);
}
export function addLack(out: FinishResult, why: FinishLack, move: number): void {
  let l = out.lacks.get(why);
  if (!l) out.lacks.set(why, (l = new Set()));
  l.add(move);
}
