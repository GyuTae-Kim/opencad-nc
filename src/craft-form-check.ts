/**
 * 650차: 도면의 모양(craft-form.ts)대로 깎였는가 — 지은 글을 다시 읽어 깎아 본 단면과, 다시 읽은 날 끝의 길로 잰다(순수 셈. 부르는 쪽은 craft-turn-check.ts).
 *
 * 모양의 점마다 겉에 수직으로 본다: 살 쪽으로 조금 들어간 점은 살이어야 하고(더 깎지 않음), 공기 쪽으로 남는다고 말한 두께보다 조금 더 나간 점은 비어야 한다(덜 깎지 않음).
 * 그래서 곧추선 턱 · 테이퍼 · 원호를 가르지 않는다. 귀에 남는 두께는 읽은 길에서 노즈까지의 거리로 재고, 지을 때 말한 것보다 두꺼우면 잘못이다.
 *
 * 일의 양: 재는 점의 수 × 곁의 이동 수.
 */
import { formAt, type Nook } from './craft-form';
import type { TurnSide } from './craft-turn';
import { Shelf, distanceTo, headingAt, lengthOf, lineEdge, pointAt, type Edge } from './rest-curve';

/** 토막마다 넣은 지름과 잰 지름(처음과 끝) */
export interface FormFact {
  /** 651차: left = 날이 들어가지 못해 도면보다 높게 남긴 데(want는 도면의 지름) */
  kind: 'flat' | 'taper' | 'arc' | 'left';
  z: [number, number];
  want: [number, number];
  have: [number, number];
}
interface FormAsk {
  side: TurnSide;
  edges: readonly Edge[];
  met: boolean;
  /** 깎기 시작한 겉의 w */
  surface: number;
  face: number;
  /** 그 Z에 남은 살의 [안, 바깥] 반지름 */
  walls(z: number): [number, number] | null;
  /** 마지막 가공에서 이송으로 간 노즈의 가운데(z, w) */
  path: readonly Edge[];
  r: number;
  /** 남길 살(정삭이면 0)과, 노즈가 귀에 더 남긴다고 말한 것 */
  leave: number;
  told: readonly Nook[];
  /** 홈 · 절단처럼 다른 가공이 지운 데 */
  skip(z: number): boolean;
  /** 651차: 그려진 겉과, 가장 뾰족한 귀에서 노즈까지가 반지름의 몇 배까지인가 */
  drawn: readonly Edge[];
  sharp: number;
  tol: number;
}

/** 토막에서 가장 가까운 점 */
function closest(e: Edge, x: number, y: number): readonly [number, number] {
  if (!e.r) {
    const [dx, dy] = [e.bx - e.ax, e.by - e.ay];
    const s = Math.min(1, Math.max(0, ((x - e.ax) * dx + (y - e.ay) * dy) / Math.max(1e-18, dx * dx + dy * dy)));
    return [e.ax + dx * s, e.ay + dy * s];
  }
  const d = Math.hypot(x - e.cx, y - e.cy) || 1;
  const on = [e.cx + ((x - e.cx) * e.r) / d, e.cy + ((y - e.cy) * e.r) / d] as const;
  // 원호의 끝 밖이면 가까운 끝
  if (Math.abs(distanceTo(e, x, y) - Math.abs(d - e.r)) < 1e-9) return on;
  return Math.hypot(x - e.ax, y - e.ay) < Math.hypot(x - e.bx, y - e.by) ? [e.ax, e.ay] : [e.bx, e.by];
}
/** at = 어긋난 Z와 w */
export function* seeForm(a: FormAsk): Generator<void, { fault: 'over' | 'left'; at: [number, number] } | { facts: FormFact[]; skin: [number, number] }> {
  const { edges, tol, r, leave } = a;
  const sign = a.side === 'out' ? 1 : -1;
  const end = edges[edges.length - 1]!;
  const reach = Math.max(2, a.sharp) * (r + leave) + tol;
  const shelf = new Shelf<null>(Math.max(reach, tol * 10));
  for (const e of a.path) shelf.add(e, null);
  const spots = new Shelf<number>(Math.max(reach, tol * 10));
  for (const q of a.told) spots.add(lineEdge(q.z, q.w, q.z, q.w), q.t);
  /** 그 자리에 살이 있나: 이 쪽의 겉만 본다 */
  const meat = (z: number, w: number): boolean => {
    const q = a.walls(z);
    return !!q && (sign > 0 ? w <= q[1] : -w >= q[0]);
  };
  const facts: FormFact[] = [];
  let [thin, thick] = [Infinity, 0];
  const list = a.met || a.surface - end.by < 4 * tol ? edges : [...edges, lineEdge(end.bx, end.by, end.bx, a.surface)];
  let count = 0;
  for (const [k, e] of list.entries()) {
    const len = lengthOf(e);
    const n = Math.min(64, Math.max(3, Math.ceil(len / (50 * tol))));
    for (let i = 0; i < n; i++) {
      if (++count % 1024 === 0) yield;
      const s = (i + 0.5) / n;
      const [z, w] = pointAt(e, s);
      const [hz, hw] = headingAt(e, s);
      const [nz, nw] = [hw, -hz];
      if (a.skip(z)) continue;
      const bad = (fault: 'over' | 'left'): { fault: 'over' | 'left'; at: [number, number] } => ({ fault, at: [z, w] });
      // 앞면의 귀에서 내려가는 비탈이나 얇은 봉우리는 그 안쪽 점이 살 밖에 놓인다
      const [bz, bw] = [z - 2 * tol * nz, w - 2 * tol * nw];
      if (!meat(bz, bw) && !a.skip(bz) && bz < a.face && bw < formAt(edges, bz) - tol / 2) return bad('over');
      // 처음부터 남길 살보다 얇던 데는 지나지 않는다
      if (a.surface - w <= leave + tol / 10) continue;
      let [far, close] = [reach, null as Edge | null];
      shelf.near(z, w, reach, (q) => {
        const v = distanceTo(q, z, w);
        if (v < far) [far, close] = [v, q];
        return false;
      });
      const t = Math.max(0, far - r);
      // 말한 것보다 두껍게 남나
      let own = 0;
      if (t > leave + 2 * tol) spots.near(z, w, 1.5 * reach, (q, v) => {
        if (Math.hypot(q.ax - z, q.ay - w) < 1.5 * reach) own = Math.max(own, v);
        return false;
      });
      if (t > leave + own + 2 * tol) return bad('left');
      // 귀에서는 가장 가까이 지난 노즈의 쪽으로 본다: 겉에 수직으로는 남은 살이 더 두껍다
      const [cz, cw] = close ? closest(close, z, w) : [z + nz, w + nw];
      const go = (t + 2 * tol) / Math.max(1e-9, Math.hypot(cz - z, cw - w));
      const [oz, ow] = [z + (cz - z) * go, w + (cw - w) * go];
      if (meat(oz, ow) && ow < a.surface + tol && !a.skip(oz)) return bad('left');
      if (!leave) continue;
      // 남길 살보다 얇게 남으면 안 된다(처음부터 얇던 데는 그대로다)
      const [iz, iw] = [z + (leave - 2 * tol) * nz, w + (leave - 2 * tol) * nw];
      if (iz < a.face - tol && iw < a.surface - tol && !a.skip(iz) && !meat(iz, iw)) return bad('over');
    }
    if (k >= edges.length || e.ax - e.bx < 8 * tol) continue;
    const level = !e.r && Math.abs(e.by - e.ay) < 1e-6;
    const read = (s: number): [number, number, number] => {
      const z = e.ax + (e.bx - e.ax) * s;
      const q = a.skip(z) ? null : a.walls(z);
      return [z, 2 * Math.abs(formAt(edges, z)), q ? 2 * (sign > 0 ? q[1] : q[0]) : NaN];
    };
    const [p, q] = level ? [read(0.5), read(0.5)] : [read(0.1), read(0.9)];
    // 그려진 겉보다 통째로 높으면 도면의 치수와 견준다
    const real = [0.1, 0.5, 0.9].map((s) => 2 * Math.abs(formAt(a.drawn, e.ax + (e.bx - e.ax) * s)));
    const off = [0.1, 0.5, 0.9].every((s, i) => Math.abs(2 * Math.abs(formAt(edges, e.ax + (e.bx - e.ax) * s)) - real[i]!) > 4 * tol);
    facts.push({ kind: off ? 'left' : e.r ? 'arc' : level ? 'flat' : 'taper', z: [e.ax, e.bx], want: off ? (level ? [real[1]!, real[1]!] : [real[0]!, real[2]!]) : [p[1], q[1]], have: [p[2], q[2]] });
    for (const [, want, have] of [p, q]) if (Number.isFinite(have)) [thin, thick] = [Math.min(thin, (sign * (have - want)) / 2), Math.max(thick, (sign * (have - want)) / 2)];
  }
  return { facts, skin: [thin === Infinity ? 0 : thin, thick] };
}
