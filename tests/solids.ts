/** 661차: 3D 모형 시험의 모형 — 표에서 세모를 짓고 이진 STL의 바이트로 */
export type V3 = [number, number, number];
export type Tri = [V3, V3, V3];
/** 네모난 덩어리의 세모 열둘(겉이 밖을 본다) */
export function block(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Tri[] {
  const p = (k: number): V3 => [k & 1 ? x1 : x0, k & 2 ? y1 : y0, k & 4 ? z1 : z0];
  return [[4, 5, 7, 6], [0, 2, 3, 1], [0, 1, 5, 4], [1, 3, 7, 5], [3, 2, 6, 7], [2, 0, 4, 6]].flatMap(([a, b, c, d]): Tri[] => [[p(a!), p(b!), p(c!)], [p(a!), p(c!), p(d!)]]);
}
/** y로 늘인 네모 기둥: (x, z) 네 점(아래 왼쪽부터 반시계) */
export function prism(q: [number, number][], y0: number, y1: number): Tri[] {
  const p = (k: number, y: number): V3 => [q[k]![0], y, q[k]![1]];
  const side = [0, 1, 2, 3].flatMap((k): Tri[] => ((n) => [[p(k, y0), p(n, y0), p(n, y1)], [p(k, y0), p(n, y1), p(k, y1)]] as Tri[])((k + 1) % 4));
  return [...side.map((t): Tri => [t[0], t[2], t[1]]), [p(0, y0), p(1, y0), p(2, y0)], [p(0, y0), p(2, y0), p(3, y0)], [p(0, y1), p(2, y1), p(1, y1)], [p(0, y1), p(3, y1), p(2, y1)]];
}
export function stl(tris: readonly Tri[]): ArrayBuffer {
  const b = new ArrayBuffer(84 + 50 * tris.length);
  const d = new DataView(b);
  d.setUint32(80, tris.length, true);
  for (const [i, t] of tris.entries()) for (const [k, v] of t.flat().entries()) d.setFloat32(84 + i * 50 + 12 + k * 4, v, true);
  return b;
}
export const flat = (tris: readonly Tri[]): Float64Array => Float64Array.from(tris.flat(2));
