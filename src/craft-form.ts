/**
 * 650차: 선반 짓기(craft-turn.ts)의 모양을 계단의 표가 아니라 선들로 — 테이퍼 · 원호가 든 단면과, 거기서 노즈의 반지름만큼 떨어진 길(순수 셈). 도면에서 그 선들을 읽는 것은 section.ts다.
 *
 * 좌표는 craft-turn.ts와 같다: (z, w)에서 바깥은 w = 반지름, 안은 w = −반지름이고, 살은 늘 w가 작은 쪽에 있다.
 *
 * **오르는 겉**(climb): 척 쪽을 향한 날은 앞에서 들어가므로, 어느 Z에서든 그보다 앞의 가장 높은 데보다 깊이 들어갈 수 없다. 그래서 깎는 모양은 「그 Z와 그보다 앞에서 가장 큰 w」다.
 * 들어갔다 나오는 데(여유 홈 · 구면의 뒤쪽 · 뒤쪽의 모따기)는 곧게 메워 두고, 그 자리와 두께를 말한다(Dip). 날의 뒤쪽 각을 모르고는 깎지 않는다.
 * 651차: 날이 내려갈 수 있는 기울기(lean)를 알면 「앞의 겉에서 그 기울기로 내려온 것보다 낮은 데」만 메운다. 그 위의 셈(날의 두 변 · 길이 · 층)은 craft-flank.ts다. lean이 한없이 크면 그려진 겉 그대로다.
 *
 * **노즈의 길**(roadAlong): 겉의 모든 점에 놓은 반지름 d의 원들 가운데 가장 높은 것 = 토막마다 d만큼 옮긴 것과 꼭짓점의 원호들의 가장 높은 데. 그래서 같은 climb으로 푼다.
 *
 * 일의 양: 토막 수 × 같은 Z에 걸린 토막 수.
 */
import { Shelf, arcEdge, distanceTo, headingAt, lengthOf, lineEdge, pointAt, shifted, type Edge, meets } from './rest-curve';

/** 깎지 않고 메워 둔 데: 앞과 뒤의 Z, 가장 깊은 자리의 Z와 w, 거기 남는 살의 두께(반지름으로) */
export interface Dip {
  from: number;
  to: number;
  z: number;
  w: number;
  t: number;
}
/** 한 쪽의 다 깎은 모양: 앞면에서 척 쪽으로. w는 줄지 않는다 */
export interface TurnForm {
  edges: Edge[];
  dips: Dip[];
  /** 651차: 그려진 겉 그대로(들어갔다 나오는 데까지). edges와 같은 데서 시작해 같은 데서 끝난다 */
  bare?: Edge[];
  /** 652차: 모양의 끝에서 척 쪽으로 이어지는, 앞 물림이 이미 다 깎은 겉. 없으면 끝의 너머는 소재 그대로다(끝이 곧추선 턱) */
  beyond?: Edge[];
}
/** 귀에 남는 살: 겉의 점과 두께 */
export interface Nook {
  z: number;
  w: number;
  t: number;
}
/** 두께 t의 둥근 살이 귀에서 겉을 따라 이어지는 길이(d = 노즈의 원) */
export const farOf = (t: number, d: number): number => Math.sqrt(t * t + 2 * t * d);

const TINY = 1e-7;
const HALF = Math.PI / 2;
/** Z로 본 한 토막: z1(앞)에서 z2(척 쪽)까지 w가 한쪽으로만 바뀐다 */
interface Piece {
  e: Edge;
  z1: number;
  z2: number;
  /** 원호가 가운데보다 위인가 */
  up: 1 | -1;
}
function heightAt({ e, up }: Piece, z: number): number {
  if (e.r) return e.cy + up * Math.sqrt(Math.max(0, e.r * e.r - (z - e.cx) ** 2));
  return e.ay + ((e.by - e.ay) * (e.ax - z)) / (e.ax - e.bx);
}
/** 토막이 높이 w를 지나는 z. 651차: (z0, w)에서 기울기 lean으로 내려가는 선을 지나는 z */
function depthAt(p: Piece, w: number, z0: number, lean: number): number {
  const { e } = p;
  if (lean) {
    const clamp = (z: number): number => Math.min(p.z1, Math.max(p.z2, z));
    if (!e.r) {
      const k = (e.ay - e.by) / (e.ax - e.bx);
      return clamp((w - lean * z0 - e.ay + k * e.ax) / (k - lean));
    }
    // 원과 선이 만나는 두 자리 가운데 이 토막의 것
    const q = w - lean * z0 - e.cy;
    const [a, b] = [1 + lean * lean, lean * q - e.cx];
    const root = Math.sqrt(Math.max(0, b * b - a * (e.cx * e.cx + q * q - e.r * e.r)));
    const off = (z: number): number => Math.abs(heightAt(p, z) - (w - lean * (z0 - z)));
    const [s, t] = [clamp((-b - root) / a), clamp((-b + root) / a)];
    return off(s) < off(t) ? s : t;
  }
  if (!e.r) return e.ax - ((e.ax - e.bx) * (w - e.ay)) / (e.by - e.ay);
  const side = Math.sign((p.z1 + p.z2) / 2 - e.cx) || 1;
  return Math.min(p.z1, Math.max(p.z2, e.cx + side * Math.sqrt(Math.max(0, e.r * e.r - (w - e.cy) ** 2))));
}
const back = (e: Edge): Edge => ({ ...e, ax: e.bx, ay: e.by, bx: e.ax, by: e.ay, a0: e.a0 + e.sweep, sweep: -e.sweep });
/** 원호를 네 방향의 끝과, 기울기가 lean인 데에서 나눈다 */
function quarters(e: Edge, lean: number): Edge[] {
  if (!e.r) return [e];
  const [lo, hi] = e.sweep > 0 ? [e.a0, e.a0 + e.sweep] : [e.a0 + e.sweep, e.a0];
  const cuts = [lo];
  for (let k = Math.ceil(lo / HALF + 1e-9); k * HALF < hi - 1e-9; k++) cuts.push(k * HALF);
  if (lean > 0 && Number.isFinite(lean)) {
    const a = Math.atan2(1, -lean);
    for (let k = Math.ceil((lo - a) / Math.PI + 1e-9); a + k * Math.PI < hi - 1e-9; k++) cuts.push(a + k * Math.PI);
    cuts.sort((p, q) => p - q);
  }
  cuts.push(hi);
  return cuts.slice(1).map((b, k) => arcEdge(e.cx, e.cy, e.r, cuts[k]!, b - cuts[k]!));
}
/** 오르기만 하거나 내리기만 하는 토막들로(가는 쪽과 차례는 그대로) */
export const parted = (e: Edge): Edge[] => (e.sweep < 0 ? quarters(e, 0).map(back).reverse() : quarters(e, 0));

export interface Climbed extends TurnForm {
  /** 선이 없는 데(z의 앞과 뒤) */
  gaps: [number, number][];
  front: number;
  back: number;
}
/** 토막들의 가장 높은 데를 앞에서부터, 낮아지지 않게(651차: 척 쪽으로 1 갈 때 lean보다 많이 낮아지지 않게. Infinity면 가장 높은 데 그대로). 방향과 차례는 상관없다 */
export function climb(edges: readonly Edge[], shallow = TINY, lean = 0): Climbed | null {
  const free = lean === Infinity;
  const pieces: Piece[] = [];
  const posts: { z: number; top: number }[] = [];
  for (const whole of edges)
    for (const q of quarters(whole, lean)) {
      const e = q.ax < q.bx ? back(q) : q;
      if (e.ax - e.bx < TINY) posts.push({ z: (e.ax + e.bx) / 2, top: Math.max(e.ay, e.by) });
      else pieces.push({ e, z1: e.ax, z2: e.bx, up: e.r && Math.sin(e.a0 + e.sweep / 2) < 0 ? -1 : 1 });
    }
  if (!pieces.length) return null;
  pieces.sort((p, q) => q.z1 - p.z1);
  posts.sort((p, q) => q.z - p.z);
  const marks: number[] = posts.map((p) => p.z);
  let live: Piece[] = [];
  for (const p of pieces) {
    marks.push(p.z1, p.z2);
    live = live.filter((q) => q.z2 < p.z1 - TINY);
    for (const q of live) for (const [s] of meets(p.e, q.e)) marks.push(pointAt(p.e, s)[0]);
    live.push(p);
  }
  marks.sort((a, b) => b - a);
  const zs: number[] = [];
  for (const z of marks) if (!zs.length || zs[zs.length - 1]! - z > TINY) zs.push(z);

  // ── 앞에서 척 쪽으로 ──
  /** 낸 토막: 곧은 것(piece가 없음)이거나 처음 토막의 한 부분 */
  const out: { piece: Piece | null; az: number; aw: number; bz: number; bw: number }[] = [];
  const dips: Dip[] = [];
  const gaps: [number, number][] = [];
  const front = zs[0]!;
  let [z, w] = [front, -Infinity];
  const line = (bz: number, bw: number): void => {
    if (Math.abs(bz - z) > TINY || Math.abs(bw - w) > TINY) out.push({ piece: null, az: z, aw: w, bz, bw });
    [z, w] = [bz, bw];
  };
  /** 지금 높이에서 더 낮아질 수 있는 만큼 낮아진 것 */
  const fall = (to: number): number => (free ? (z - to > TINY ? -Infinity : w) : lean ? w - lean * (z - to) : w);
  const level = (to: number): void => void (!free && z - to > TINY && line(to, fall(to)));
  const rise = (at: number, top: number): void => {
    if (top <= fall(at) + TINY && !free) return;
    if (w === -Infinity) w = top;
    else {
      level(at);
      line(at, top);
    }
  };
  /** 겉보다 낮은 데 */
  const sunk = (from: number, to: number, p: Piece): void => {
    const [a, b] = [heightAt(p, from), heightAt(p, to)];
    const [low, at] = fall(from) - a > fall(to) - b ? [a, from] : [b, to];
    const t = fall(at) - low;
    if (!(t > shallow) || from - to < TINY) return;
    const last = dips[dips.length - 1];
    if (last && last.to - from < TINY && Math.abs(last.w + last.t - w + lean * (z - last.z)) < 4 * TINY * (1 + lean)) {
      last.to = to;
      if (t > last.t) [last.z, last.w, last.t] = [at, low, t];
    } else dips.push({ from, to, z: at, w: low, t });
  };
  let [next, post] = [0, 0];
  live = [];
  for (let k = 0; k < zs.length; k++) {
    const [hi, lo] = [zs[k]!, zs[k + 1]];
    while (next < pieces.length && pieces[next]!.z1 >= hi - TINY) live.push(pieces[next++]!);
    let best: Piece | null = null;
    if (lo !== undefined) {
      live = live.filter((p) => p.z2 <= lo + TINY);
      let most = -Infinity;
      for (const p of live) {
        const v = heightAt(p, (hi + lo) / 2);
        if (v > most) [best, most] = [p, v];
      }
      if (k === 0 && best) w = heightAt(best, hi);
    }
    // 그려진 겉 그대로면 곧추선 선은 이웃한 토막들이 잇는다: 맨 끝의 것만 본다
    for (; post < posts.length && posts[post]!.z >= hi - TINY; post++) if (!free || (lo === undefined && posts[post]!.top > w)) rise(hi, posts[post]!.top);
    if (lo === undefined) break;
    if (!best) {
      gaps.push([hi, lo]);
      continue;
    }
    const [a, b] = [heightAt(best, hi), heightAt(best, lo)];
    rise(hi, a);
    if (!free && b <= fall(lo) + TINY) {
      sunk(hi, lo, best);
      continue;
    }
    // 오르는 토막: 지금 높이를 지나는 데부터
    const from = free || a >= fall(hi) - TINY ? hi : depthAt(best, w, z, lean);
    if (from < hi) sunk(hi, from, best);
    level(from);
    const last = out[out.length - 1];
    if (last?.piece === best && Math.abs(last.bz - from) < 2 * TINY) [last.bz, last.bw] = [lo, b];
    else out.push({ piece: best, az: from, aw: w, bz: lo, bw: b });
    [z, w] = [lo, b];
  }
  level(zs[zs.length - 1]!);
  const made: Edge[] = [];
  for (const q of out) {
    const was = made[made.length - 1];
    const [az, aw] = was ? [was.bx, was.by] : [q.az, q.aw];
    if (Math.hypot(q.bz - az, q.bw - aw) < 4 * TINY) continue;
    const { piece: p } = q;
    if (!p?.e.r) {
      // 한 줄에 놓인 것은 잇는다
      const same = was && !was.r && Math.abs((was.bx - was.ax) * (q.bw - aw) - (was.by - was.ay) * (q.bz - az)) <= 1e-9 * lengthOf(was) * Math.hypot(q.bz - az, q.bw - aw);
      if (same) made[made.length - 1] = lineEdge(was.ax, was.ay, q.bz, q.bw);
      else made.push(lineEdge(az, aw, q.bz, q.bw));
      continue;
    }
    const { cx, cy, r } = p.e;
    const angle = (x: number, y: number): number => Math.atan2(y - cy, x - cx);
    const a0 = angle(q.az, q.aw);
    let sweep = angle(q.bz, q.bw) - a0;
    if (sweep > Math.PI) sweep -= 2 * Math.PI;
    if (sweep < -Math.PI) sweep += 2 * Math.PI;
    // 두 끝은 이웃과 이어지게 그대로 둔다
    if (was?.r && Math.hypot(was.cx - cx, was.cy - cy) < TINY && Math.abs(was.r - r) < TINY && Math.sign(was.sweep) === Math.sign(sweep)) made[made.length - 1] = { ...was, bx: q.bz, by: q.bw, sweep: was.sweep + sweep };
    else made.push({ ax: az, ay: aw, bx: q.bz, by: q.bw, cx, cy, r, a0, sweep });
  }
  return { edges: made, dips, gaps, front, back: zs[zs.length - 1]! };
}

/** 모양의 z에서의 w. 곧추선 데에서는 위쪽. 앞면보다 앞이면 −∞, 끝보다 척 쪽이면 +∞ */
export function formAt(edges: readonly Edge[], z: number): number {
  const n = edges.length;
  if (!n || z > edges[0]!.ax + TINY) return -Infinity;
  if (z < edges[n - 1]!.bx - TINY) return Infinity;
  let [lo, hi] = [0, n - 1];
  // 그 z까지 간 마지막 토막
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (edges[mid]!.ax >= z - TINY) lo = mid;
    else hi = mid - 1;
  }
  const e = edges[lo]!;
  if (e.ax - e.bx < TINY) return Math.max(e.ay, e.by);
  const at = Math.min(e.ax, Math.max(e.bx, z));
  return e.r ? e.cy + (Math.sin(e.a0 + e.sweep / 2) < 0 ? -1 : 1) * Math.sqrt(Math.max(0, e.r * e.r - (at - e.cx) ** 2)) : e.ay + ((e.by - e.ay) * (e.ax - at)) / (e.ax - e.bx);
}
/** 토막의 처음부터 높이 top이나 자리 z까지만. 더 오르지 않는 나머지는 버린다 */
function until(edges: readonly Edge[], done: (e: Edge, s: number) => boolean): { edges: Edge[]; cut: boolean } {
  const out: Edge[] = [];
  for (const e of edges) {
    if (!done(e, 1)) {
      out.push(e);
      continue;
    }
    let [lo, hi] = [0, 1];
    if (!done(e, 0)) for (let k = 0; k < 60; k++) {
      const mid = (lo + hi) / 2;
      if (done(e, mid)) hi = mid;
      else lo = mid;
    }
    if (!done(e, 0) && lengthOf(e) * hi > 4 * TINY) {
      const [x, y] = pointAt(e, hi);
      out.push({ ...e, bx: x, by: y, sweep: e.sweep * hi });
    }
    return { edges: out, cut: true };
  }
  return { edges: out, cut: false };
}
/** 소재의 겉(w = surface)에 이르는 데까지. 끝의 곧추선 데는 뗀다: 끝은 늘 겉까지 곧추선 턱이다. met = 겉에 비스듬히 닿아 끝났다 */
export function withinStock(edges: readonly Edge[], surface: number): { edges: Edge[]; met: boolean } {
  const q = until(edges, (e, s) => pointAt(e, s)[1] >= surface - TINY);
  let met = q.cut;
  while (q.edges.length && ((e) => e.ax - e.bx < TINY)(q.edges[q.edges.length - 1]!)) {
    q.edges.pop();
    met = false;
  }
  return { edges: q.edges, met };
}

/** 겉을 d만큼 옮긴 토막들(차례대로, 서로 지나는 것 그대로). last = 마지막 점의 뒤로 이어지는 쪽 */
function spread(edges: readonly Edge[], d: number, last: readonly [number, number], first: readonly [number, number] = [0, 1]): Edge[] {
  const pieces: Edge[] = [];
  /** 볼록한 귀의 두 법선 사이를 돈다. 오목한 귀는 옮긴 두 토막이 서로 지나므로 돌 데가 없다 */
  const bend = (z: number, w: number, p: readonly [number, number], q: readonly [number, number]): void => {
    const turn = Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1]);
    if (turn > 1e-9) pieces.push(arcEdge(z, w, d, Math.atan2(-p[0], p[1]), turn));
  };
  if (!(d > TINY)) return [...edges];
  bend(edges[0]!.ax, edges[0]!.ay, first, headingAt(edges[0]!, 0));
  edges.forEach((e, k) => {
    const s = shifted(e, -d);
    if (s) pieces.push(s);
    // 노즈보다 작게 오목한 원호는 옮기면 사라진다: 그 두 끝의 원을 대신 둔다
    else for (const [z, w] of [[e.ax, e.ay], [e.bx, e.by]] as const) pieces.push(arcEdge(z, w, d, 0, HALF), arcEdge(z, w, d, HALF, HALF));
    const f = edges[k + 1];
    bend(e.bx, e.by, headingAt(e, 1), f ? headingAt(f, 0) : last);
  });
  return pieces;
}
/** 651차: 낮아지기도 하는 겉에서 d만큼 떨어진 노즈의 길 모두(앞에서 척 쪽으로). fall = 끝의 귀를 이 기울기로 내려가는 데까지 돈다 */
export const roadOver = (edges: readonly Edge[], d: number, fall = 0): Edge[] => climb(spread(edges, d, [-1, -fall]), TINY, Infinity)?.edges ?? [];

/**
 * 겉에서 d만큼 떨어진 노즈의 길. 첫 토막은 앞의 공기 속(gap만큼)에서 들어가는 것이고, 끝은 w = out까지 곧게 나온다.
 * met = 겉이 소재의 겉에 비스듬히 닿아 끝났다(아니면 끝에 곧추선 턱이 있다). lies = 앞날의 각(craft-flank.ts)
 * 652차: on = 끝의 너머에 이미 깎여 있는 겉. 길은 둘을 함께 굴러 노즈의 가운데가 끝의 바로 위에 올 때 그친다: 이음매에 노즈의 둥근 턱이 남지 않고, 너머의 겉이 바로 올라가도 파고들지 않는다
 */
export function roadAlong(edges: readonly Edge[], met: boolean, d: number, gap: number, out: number, lies = 90, on: readonly Edge[] = []): Edge[] {
  const n = edges.length;
  // 앞날이 누웠으면 앞면의 귀를 그 기울기에서부터 돈다: 곧추선 데서 시작하면 앞날이 귀를 누른다
  const lie = lies < 90 ? [-Math.cos((lies * Math.PI) / 180), Math.sin((lies * Math.PI) / 180)] as const : ([0, 1] as const);
  const [first, end] = [edges[0]!, edges[n - 1]!];
  /** 651차: 낮아지는 데가 있는가 */
  const dips = edges.some((e) => e.by < e.ay - TINY || (e.r > 0 && headingAt(e, 1)[1] < -1e-9));
  const last = met ? end.bx : end.bx + d;
  const road = until(climb(spread([...edges, ...on.filter((e) => e.ax > end.bx - 2 * d)], d, met ? [-1, 0] : [0, 1], lie), TINY, dips ? Infinity : 0)!.edges, (e, s) => pointAt(e, s)[0] <= last + TINY).edges;
  // 곧추선 토막이 끝에 놓이면(둥근 귀가 턱에 접함) until이 뗀다: 어차피 그 자리에서 곧게 나온다
  const tail = road[road.length - 1];
  const [z, w] = tail ? [tail.bx, tail.by] : [last, end.by + d];
  if (z - last > 4 * TINY) road.push(lineEdge(z, w, last, w));
  road.push(lineEdge(last, w, last, Math.max(w, out)));
  // ── 들어가기 ──
  // 앞 귀를 도는 원호 다음이 첫 토막의 것이고 그 토막이 축에서 60도 안으로 누웠으면, 귀를 돌지 않고 그 선을 공기 속으로 늘인 데서 들어간다. 아니면 45도로 다가간다
  const [hz, hw] = headingAt(first, 0);
  const lead = d > TINY ? road[1] : road[0];
  const at = [first.ax + hw * d, first.ay - hz * d] as const;
  const plain = !!lead && hz <= -0.5 && Math.hypot(lead.ax - at[0], lead.ay - at[1]) < 1e-5 && (d <= TINY || (road[0]!.r > 0 && Math.abs(road[0]!.r - d) < 1e-6));
  if (plain && d > TINY) road.shift();
  const go = road[0]!;
  const [bz, bw] = plain ? [-hz, -hw] : lies < 45 ? [-lie[0], -lie[1]] : [Math.SQRT1_2, -Math.SQRT1_2];
  const away = Math.max(gap, (first.ax + d + gap - go.ax) / bz);
  // 앞면부터 내려가는 모양이면 소재의 겉 위에서 내려온다: 더 물러나면 안쪽의 바가 반대편 벽에 닿는다
  const far = bw > TINY ? Math.min(away, Math.max(0, (out - go.ay) / bw)) : away;
  return [lineEdge(go.ax + bz * far, go.ay + bw * far, go.ax, go.ay), ...road];
}
/** 노즈가 들어가지 못해 귀에 남는 살들(d를 뺀 두께). 곧추선 끝 턱의 귀도 본다 */
export function nooks(edges: readonly Edge[], met: boolean, road: readonly Edge[], d: number, least: number, sharp = 1.5): Nook[] {
  if (!(d > TINY)) return [];
  const shelf = new Shelf<null>(2 * d);
  for (const e of road) shelf.add(e, null);
  // 오르기만 하는 겉의 귀는 직각보다 뾰족하지 않다: 길은 늘 1.42d 안에 있다. 651차: 내려갔다 오르는 귀는 더 뾰족하다(sharp)
  const over = (z: number, w: number): number => {
    let best = Infinity;
    // 거의 모든 점은 길에서 d만큼 떨어져 있다: 가까운 데부터 보고, 없을 때만 더 멀리
    for (const most of sharp > 1.5 ? [1.05 * d, sharp * d] : [1.05 * d, 1.5 * d]) {
      best = most;
      shelf.near(z, w, most, (e) => {
        best = Math.min(best, distanceTo(e, z, w));
        return false;
      });
      if (best < most) break;
    }
    return best - d;
  };
  const out: Nook[] = [];
  const put = (z: number, w: number, t: number): void => {
    if (!(t > least)) return;
    // 한 귀를 이웃한 두 토막이 함께 내거나, 짧은 토막들이 한 귀를 이룬다
    const had = out[out.length - 1];
    if (!had || Math.hypot(had.z - z, had.w - w) > d / 4) out.push({ z, w, t });
    else if (t > had.t) Object.assign(had, { z, w, t });
  };
  for (const [k, e] of edges.entries()) {
    const n = e.r && e.sweep < 0 ? 12 : Math.min(12, Math.max(1, Math.ceil(lengthOf(e) / d)));
    const at = Array.from({ length: n + 1 }, (_, i) => over(...(pointAt(e, i / n) as [number, number])));
    // 두 끝이 모두 귀인 토막이 있다: 봉우리마다
    for (const [i, v] of at.entries()) {
      if (!(v > least) || v < (at[i - 1] ?? -Infinity) || v <= (at[i + 1] ?? -Infinity)) continue;
      // 끝이 소재의 겉에서 끝난 것이면 그 끝은 볼록한 귀다
      if (k === edges.length - 1 && met && i === n) continue;
      let [s, t] = [i / n, v];
      if (i > 0 && i < n) {
        let [lo, hi] = [s - 1 / n, s + 1 / n];
        for (let q = 0; q < 40; q++) {
          const [a, b] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
          if (over(...(pointAt(e, a) as [number, number])) < over(...(pointAt(e, b) as [number, number]))) lo = a;
          else hi = b;
        }
        s = (lo + hi) / 2;
        t = over(...(pointAt(e, s) as [number, number]));
      }
      put(...(pointAt(e, s) as [number, number]), t);
    }
  }
  return out;
}
