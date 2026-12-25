/**
 * 617차: 선반의 허공 — 이송으로 가는 날에서 깎고 남은 회전체(turn-solid.ts)까지의 가장 가까운 거리(순수 셈). 닿는지는 turn.ts가 날이 없앤 단면으로 안다. 시간으로 바꾸는 것은 air.ts.
 *
 * 날은 노즈의 원이다. 폭이 있는 날(홈)은 두 귀의 원, 드릴은 끝점과 바깥 귀로 본다. 공구의 몸은 보지 않는다: 치수가 프로그램에 없다.
 * 일의 양: 토막마다 그 둘레에 든 축의 토막 수. 앞에서 잰 거리보다 가까워질 수 없는 데는 건너뛴다.
 */
import { AIR_FAR, type AirPiece } from './air';
import type { TurnTool } from './turn';
import type { Slab, TurnSolid } from './turn-solid';

type P = readonly [z: number, x: number];

/** 선분 a-b에서 점 q까지 */
function toPoint(a: P, b: P, q: P): number {
  const [vz, vx] = [b[0] - a[0], b[1] - a[1]];
  const l2 = vz * vz + vx * vx;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * vz + (q[1] - a[1]) * vx) / l2)) : 0;
  return Math.hypot(q[0] - a[0] - vz * t, q[1] - a[1] - vx * t);
}
const cross = (a: P, b: P, c: P): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
/** 두 선분 사이의 거리(만나면 0) */
function between(a: P, b: P, c: P, d: P): number {
  if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return 0;
  return Math.min(toPoint(a, b, c), toPoint(a, b, d), toPoint(c, d, a), toPoint(c, d, b));
}

/** 선분 a-b에서 살까지(most보다 멀면 most) */
function toSolid(solid: TurnSolid, a: P, b: P, most: number): number {
  let best = most;
  const [lo, hi] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
  const [low, high] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
  for (let s: Slab | null = solid.find(lo - most); s && s.z0 <= hi + best; s = s.next) {
    if (s.z1 < lo - best) continue;
    for (let k = 0; k < s.iv.length; k += 4) {
      // 선분이 통째로 바깥이나 안쪽에 있으면 그쪽 겉만 본다
      const [in0, in1, out0, out1] = [s.iv[k]!, s.iv[k + 1]!, s.iv[k + 2]!, s.iv[k + 3]!];
      if (low >= Math.max(out0, out1)) {
        if (low - Math.max(out0, out1) < best) best = Math.min(best, between(a, b, [s.z0, out0], [s.z1, out1]));
        continue;
      }
      if (high <= Math.min(in0, in1)) {
        if (Math.min(in0, in1) - high < best) best = Math.min(best, between(a, b, [s.z0, in0], [s.z1, in1]));
        continue;
      }
      const quad: P[] = [[s.z0, in0], [s.z1, in1], [s.z1, out1], [s.z0, out0]];
      // 선분의 처음이 살 안이면 0
      const [z, x] = a;
      if (z > s.z0 && z < s.z1) {
        const t = (z - s.z0) / (s.z1 - s.z0);
        if (x > in0 + (in1 - in0) * t && x < out0 + (out1 - out0) * t) return 0;
      }
      for (let e = 0; e < 4; e++) best = Math.min(best, between(a, b, quad[e]!, quad[(e + 1) % 4]!));
      if (best <= 0) return 0;
    }
  }
  return best;
}

/** 길 run의 [from, to]에서 살까지의 가장 가까운 거리. 토막의 좌표는 노즈의 중심(홈 날은 왼쪽 · 안쪽 귀의 중심, 드릴은 끝)이다. AIR_FAR나 most보다 멀면 null */
export function turnGap(solid: TurnSolid, tool: TurnTool, mm: number, run: readonly AirPiece[], from: number, to: number, most = Infinity): number | null {
  const far = Math.min(AIR_FAR * mm, most);
  const r = tool.kind === 'turn' ? tool.r : tool.kind === 'drill' ? 0 : Math.min(tool.r, tool.size / 2);
  const wide = tool.size - 2 * r;
  const half = tool.size / 2;
  /** 날의 끝들: 토막의 좌표에서 떨어진 만큼 */
  const tips: P[] = tool.kind === 'groove' ? [[0, 0], [wide, 0]] : tool.kind === 'face' ? [[0, 0], [0, wide]] : tool.kind === 'drill' ? [[0, 0], [half / Math.tan((tool.angle * Math.PI) / 360), half]] : [[0, 0]];
  let best = far;
  let at = 0;
  let known = 0;
  let gone = 0;
  for (const p of run) {
    const [lo, hi] = [Math.max(from, at) - at, Math.min(to, at + p.len) - at];
    at += p.len;
    if (!(hi > lo)) continue;
    gone += hi - lo;
    // 가까워질 수 있는 것은 간 길만큼이다
    if (known - gone >= best) continue;
    const on = (v: number, o: P): P => [p.a[0] + ((p.b[0] - p.a[0]) * v) / p.len + o[0], p.a[1] + ((p.b[1] - p.a[1]) * v) / p.len + o[1]];
    known = tips.reduce((n, o) => Math.min(n, Math.max(0, toSolid(solid, on(lo, o), on(hi, o), far + r) - r)), far);
    gone = 0;
    best = Math.min(best, known);
    if (best <= 0) return 0;
  }
  return best < far ? best : null;
}
