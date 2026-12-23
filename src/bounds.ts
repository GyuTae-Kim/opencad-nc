/** 범위 상자(min xyz, max xyz 6개) 도움 — 해석기·장면·깎기 소재가 함께 쓴다. 581차: model.ts에서 옮김(model.ts는 첫 화면 조각에 들어 깎기만 쓰는 것까지 첫 화면에 실렸다) */
import type { Box3 } from 'opencad-viewer3d/types';
import { PLANE_AXES } from './model';

/** 호가 지나는 범위를 box(min xyz, max xyz 6개)에 넓힌다 */
export function arcExtend(s: ArrayLike<number>, e: ArrayLike<number>, center: ArrayLike<number>, plane: number, sweep: number, box: Float64Array): void {
  const [a0, a1] = PLANE_AXES[plane] ?? PLANE_AXES[0]!;
  extendBox(box, s[0]!, s[1]!, s[2]!);
  extendBox(box, e[0]!, e[1]!, e[2]!);
  const u0 = s[a0]! - center[a0]!;
  const v0 = s[a1]! - center[a1]!;
  const r = Math.max(Math.hypot(u0, v0), Math.hypot(e[a0]! - center[a0]!, e[a1]! - center[a1]!));
  const t0 = Math.atan2(v0, u0);
  const lo = Math.min(t0, t0 + sweep);
  const hi = Math.max(t0, t0 + sweep);
  const H = Math.PI / 2;
  // 사분점(0, 90, 180, 270도)이 범위 안이면 넣는다
  for (let k = Math.ceil(lo / H); k * H <= hi && k - Math.ceil(lo / H) < 8; k++) {
    const t = k * H;
    const c = Math.round(Math.cos(t));
    const sn = Math.round(Math.sin(t));
    const p0 = center[a0]! + r * c;
    const p1 = center[a1]! + r * sn;
    const q = [s[0]!, s[1]!, s[2]!];
    q[a0] = p0;
    q[a1] = p1;
    extendBox(box, q[0]!, q[1]!, q[2]!);
  }
}

export function emptyBox(): Float64Array {
  return new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
}
export function extendBox(b: Float64Array, x: number, y: number, z: number): void {
  if (x < b[0]!) b[0] = x;
  if (y < b[1]!) b[1] = y;
  if (z < b[2]!) b[2] = z;
  if (x > b[3]!) b[3] = x;
  if (y > b[4]!) b[4] = y;
  if (z > b[5]!) b[5] = z;
}
export function boxOf(b: Float64Array): Box3 | undefined {
  if (!(b[0]! <= b[3]!)) return undefined;
  return { min: [b[0]!, b[1]!, b[2]!], max: [b[3]!, b[4]!, b[5]!] };
}
