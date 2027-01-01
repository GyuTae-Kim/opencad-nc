/**
 * 649차: 도면의 선을 따라 깎는 길(순수 셈) — 홈 · 밑줄 · 새김처럼 닫히지 않은 선. 가공 짓기(craft.ts)가 부르고, 다시 읽어 재는 것은 craft-draw-check.ts다.
 *
 * | 넣은 것 | 길 |
 * |---|---|
 * | 선의 가운데 | 공구의 가운데가 선 위를 간다. 스스로 가로지르거나 닫힌 선도 된다 |
 * | 선의 왼쪽 · 오른쪽 | 공구 반지름과 남길 살만큼 떨어져 간다(rest-curve.ts ringsAt). 고른 선은 모두 넘지 않을 벽이다. 왼쪽은 선의 처음(outline.ts Strand)에서 끝을 볼 때의 왼쪽이다 |
 * | 끝에서 더 나갈 거리 | 두 끝에서 공구의 가운데가 선의 쪽으로 곧게 더 가는 거리. 음수면 선을 따라 잰 그만큼 못 미친다. 0이면 홈은 선의 끝에서 공구 반지름만큼 더 나간다 |
 * | 한 쪽으로 | 층마다 안전 높이로 물러났다가 처음 끝으로 돌아온다 |
 * | 오가며 | 끝에서 그대로 다음 층으로 내려가 되짚어 온다 |
 *
 * **내려가기**: 끝이 소재 밖이면 거기서 곧게. 안이면 선을 따라 비스듬히 오가며 내려갔다가 처음 끝으로 돌아와 다시 간다(비탈이 남지 않는다). 닫힌 선은 돌면서 내려간다.
 *
 * **선의 차례**: 가까운 끝부터 이은 뒤, 뒤집거나 옮겨 보며 급속을 줄인다. 가장 짧다는 보증은 없고, 그린 차례보다 길어지지는 않는다.
 *
 * 일의 양: 토막 수 × 곁의 토막 수 + 선의 수의 제곱 × 고치는 바퀴(ROUNDS까지).
 */
import { Walls, Way, footOn, holds, peak, rings, type DrawFault, type DrawStep, type Left } from './craft-draw';
import { reversed, turned } from './outline';
import { Road, Shelf, arcEdge, distanceTo, headingAt, lengthOf, lineEdge, pointAt, type Chain, type Edge, type P2, type Rim } from './rest-curve';

export interface LineDraw {
  list: { edges: Edge[]; closed: boolean }[];
  /** 0 가운데, 1 왼쪽, −1 오른쪽 */
  side: 0 | 1 | -1;
  /** 두 끝에서 공구의 가운데가 더 나갈 거리(음수면 못 미침) */
  more: number;
}
interface LineAsk {
  line: LineDraw;
  dia: number;
  leave: number;
  way: 'climb' | 'up' | 'zig';
  /** 비스듬히 내려가는 각의 탄젠트. 곧게면 null */
  tan: number | null;
  top: number;
  zs: number[];
  safe: number;
  gap: number;
  mm: number;
  stop: boolean;
  /** 소재의 네모까지(안이면 +) */
  inside(x: number, y: number): number;
}
interface LineMade {
  steps: DrawStep[];
  left: Left[];
  thin: { x: number; y: number; t: number }[];
  wall: Edge[];
  dives: number;
}
/** 길 하나. free = 어느 끝에서 시작해도 된다 */
interface Lane {
  edges: Edge[];
  closed: boolean;
  free: boolean;
}
/** 비스듬히 내려가려면 선이 이보다 길어야 한다(공구 지름의 몇 배) */
const ROOM = 0.5;
const ROUNDS = 12;
/** 이보다 많은 선은 가까운 것부터 잇기만 한다 */
const FEW = 400;

/** 두 끝을 곧게 늘이거나(+) 줄인(−) 것. 남는 것이 없으면 null */
export function stretched(l: readonly Edge[], a: number, b: number): Edge[] | null {
  const all = l.reduce((q, e) => q + lengthOf(e), 0);
  let out: Edge[] = [...l];
  if (a < 0 || b < 0) {
    const [from, to] = [Math.max(0, -a), all - Math.max(0, -b)];
    if (to - from < 1e-6) return null;
    out = new Road<Rim>({ edges: out, of: out.map((e) => ({ e, side: 1 })), closed: false }).slice(from, to).edges;
  }
  if (a > 0) {
    const [[x, y], [u, v]] = [pointAt(out[0]!, 0), headingAt(out[0]!, 0)];
    out.unshift(lineEdge(x - u * a, y - v * a, x, y));
  }
  if (b > 0) {
    const e = out[out.length - 1]!;
    const [[x, y], [u, v]] = [pointAt(e, 1), headingAt(e, 1)];
    out.push(lineEdge(x, y, x + u * b, y + v * b));
  }
  return out;
}
const headOf = (l: readonly Edge[]): P2 => [l[0]!.ax, l[0]!.ay];
const tailOf = (l: readonly Edge[]): P2 => [l[l.length - 1]!.bx, l[l.length - 1]!.by];
const gapOf = (a: P2, b: P2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function* makeLine(a: LineAsk): Generator<void, LineMade | [DrawFault, ...number[]]> {
  const { line, mm } = a;
  const r = a.dia / 2;
  const fine = 0.004 / mm;
  if (!line.list.length) return ['none'];
  const lanes: Lane[] = [];
  let left: Left[] = [];
  if (!line.side)
    for (const s of line.list) {
      const edges = s.closed ? s.edges : stretched(s.edges, line.more, line.more);
      if (!edges) return ['line-short', ...headOf(s.edges), s.edges.reduce((q, e) => q + lengthOf(e), 0), 2 * -line.more];
      lanes.push({ edges, closed: s.closed, free: !s.closed });
    }
  else {
    const got = yield* beside(a, line.side, r + a.leave, fine);
    if (Array.isArray(got)) return got;
    for (const l of got.lanes) lanes.push(l);
    left = got.left;
    if (left.length && a.stop) return ['left', left.length, left[0]!.t, left[0]!.x, left[0]!.y];
  }
  yield;
  // ── 짓기 ──
  const way = new Way(5e4 / mm, fine);
  const airy = (p: P2): boolean => a.inside(p[0], p[1]) <= -r;
  let begun = false;
  let dives = 0;
  const hop = (p: P2, was: number): void => {
    if (begun) {
      way.to(0, way.x, way.y, a.safe);
      way.to(0, p[0], p[1], a.safe);
      way.to(0, p[0], p[1], Math.min(a.safe, was + a.gap));
    }
    begun = true;
  };
  for (const { edges, closed } of yield* tour(lanes, a.zs.length, a.way === 'zig')) {
    yield;
    dives++;
    let road = new Road<Rim>({ edges, of: edges.map((e) => ({ e, side: 1 })), closed });
    const L = road.length;
    /** from에서 to까지의 토막(거꾸로도). 닫힌 선이면 여러 바퀴도 */
    const walk = (from: number, to: number): Edge[] => {
      if (to < from) return reversed(walk(to, from));
      const out: Edge[] = [];
      for (let v = from; to - v > 1e-9; v += L) for (const e of road.slice(v, Math.min(to, v + L)).edges) out.push(e);
      return out;
    };
    let was = a.top;
    let pos = 0;
    if (closed && begun) pos = nearest(road, way.x, way.y);
    for (const [k, z] of a.zs.entries()) {
      const start = road.at(pos);
      if (!k || (!closed && a.way !== 'zig')) hop(start, was);
      const air = !closed && airy(start);
      const deep = a.tan === null || air ? 0 : (was - z) / a.tan;
      if (deep && !closed && L < ROOM * a.dia - fine) return ['deep-ramp', ...start, L, ROOM * a.dia];
      if (deep / L > 5000) return ['many', deep / L];
      if (!air) way.to(1, start[0], start[1], was);
      if (closed) {
        if (deep) way.sink(walk(pos, pos + deep), z);
        else way.to(1, start[0], start[1], z);
        pos = (pos + deep) % L;
        way.run(2, walk(pos, pos + L), z);
      } else {
        if (!deep) way.to(1, start[0], start[1], z);
        let [v, need] = [0, deep];
        for (let dir = 1; need > 1e-9; dir = -dir) {
          const by = Math.min(need, dir > 0 ? L - v : v);
          way.sink(walk(v, v + dir * by), way.z - ((way.z - z) * by) / need);
          v += dir * by;
          need -= by;
        }
        if (v > 0) way.run(2, walk(v, 0), z);
        way.run(2, walk(0, L), z);
        if (a.way === 'zig') {
          const back = reversed(road.c.edges);
          road = new Road<Rim>({ edges: back, of: back.map((e) => ({ e, side: 1 })), closed });
        }
      }
      was = z;
    }
  }
  return { steps: way.steps, left, thin: yield* ribs(lanes, a, r, fine), wall: lanes.flatMap((l) => l.edges), dives };
}
function nearest(road: Road<Rim>, x: number, y: number): number {
  let [best, at] = [Infinity, 0];
  const n = Math.min(720, Math.max(24, road.c.edges.length * 4));
  for (let k = 0; k < n; k++) {
    const d = gapOf(road.at((k * road.length) / n), [x, y]);
    if (d < best) [best, at] = [d, (k * road.length) / n];
  }
  return at;
}

/** near = 고른 쪽의 옆(아니면 저쪽 옆과 두 끝) */
interface Side extends Rim {
  near: boolean;
}
/** 닫힌 고리에서 고른 쪽의 옆만 이어진 대로 */
function sideOnly(c: Chain<Side>): { edges: Edge[]; closed: boolean }[] {
  const n = c.edges.length;
  const from = c.of.findIndex((w) => !w.near);
  if (from < 0) return [{ edges: c.edges, closed: true }];
  const out: { edges: Edge[]; closed: boolean }[] = [];
  let on = false;
  for (let i = 1; i <= n; i++) {
    const k = (from + i) % n;
    const { near } = c.of[k]!;
    if (near && !on) out.push({ edges: [], closed: false });
    if (near) out[out.length - 1]!.edges.push(c.edges[k]!);
    on = near;
  }
  return out;
}
/** 선의 한쪽으로 d만큼 떨어진 길들과, 다른 선에 막혀 닿지 못하는 데 */
function* beside(a: LineAsk, side: 1 | -1, d: number, fine: number): Generator<void, { lanes: Lane[]; left: Left[] } | [DrawFault, ...number[]]> {
  const { list, more } = a.line;
  const shut = list.find((s) => s.closed);
  if (shut) return ['line-closed', ...headOf(shut.edges)];
  const walls = new Walls(Math.max(d, 1e-3) * 2, list.flatMap((s) => s.edges));
  // 선마다 갔다가 되돌아오는 고리를 한 바퀴 두른다: 다른 선의 저쪽 옆이나 끝에 막히는 데에서도 꼭 거기까지 끊긴다. 그 가운데 고른 쪽의 것만 쓴다
  const spare = Math.max(0, -more);
  /** 못 미치게 한 두 끝의 토막은 벽이기만 하다 */
  const split = (l: readonly Edge[]): Side[] => {
    const road = new Road<Rim>({ edges: [...l], of: l.map((e) => ({ e, side })), closed: false });
    const at = (a0: number, b0: number, near: boolean): Side[] => (b0 > a0 ? road.slice(a0, b0).edges.map((e) => ({ e, side, near })) : []);
    return spare ? [...at(0, spare, false), ...at(spare, road.length - spare, true), ...at(road.length - spare, road.length, false)] : l.map((e) => ({ e, side, near: true }));
  };
  for (const { edges } of list) {
    const all = edges.reduce((q, e) => q + lengthOf(e), 0);
    if (all <= 2 * spare + fine) return ['line-short', ...headOf(edges), all, 2 * spare];
  }
  const rims = list.flatMap((s) => [...split(s.edges), ...reversed(s.edges).map((e): Side => ({ e, side, near: false }))]);
  const caps = (by: number): { e: Edge; of: Side }[] =>
    list.flatMap((s) => [s.edges[s.edges.length - 1]!, turned(s.edges[0]!)].map((e) => {
      const [hx, hy] = headingAt(e, 1);
      return { e: arcEdge(e.bx, e.by, by, Math.atan2(side * hx, -side * hy), -side * Math.PI), of: { e, side, near: false } };
    }));
  // 폭이 꼭 맞는 데에서도 끊기지 않게 조금 당긴다
  const around = yield* rings(rims, d - fine / 200, fine, caps);
  if (!around) return ['shape'];
  const chains = around.flatMap(sideOnly).filter((c) => c.edges.reduce((q, e) => q + lengthOf(e), 0) > 10 * fine);
  /** 선의(못 미치게 했으면 그만큼 줄인) 두 끝에서 옆으로 d만큼 옮긴 자리: 거기서 끝나는 길만 더 나간다 */
  const ends = list.map(({ edges: all }): [P2, P2] => {
    const l = spare ? stretched(all, -spare, -spare)! : all;
    const z = l[l.length - 1]!;
    const off = (p: P2, h: P2): P2 => [p[0] - side * h[1] * d, p[1] + side * h[0] * d];
    return [off(headOf(l), headingAt(l[0]!, 0)), off(tailOf(l), headingAt(z, 1))];
  });
  const lanes: Lane[] = [];
  for (const c of chains) {
    const own = [ends.some((e) => gapOf(e[0], headOf(c.edges)) < fine), ends.some((e) => gapOf(e[1], tailOf(c.edges)) < fine)];
    const edges = c.closed || more <= 0 ? c.edges : stretched(c.edges, own[0] ? more : 0, own[1] ? more : 0)!;
    // 한쪽이라도 막힌 짧은 토막에는 비스듬히 내려갈 수 없다: 닿지 못하는 데로 말한다
    if (a.tan !== null && !c.closed && !(own[0] && own[1]) && edges.reduce((q, e) => q + lengthOf(e), 0) < ROOM * a.dia) continue;
    if (more > 0 && !c.closed)
      for (const [k, e] of [[0, edges[0]!], [1, edges[edges.length - 1]!]] as const)
        if (own[k] && !holds(e, (x, y) => walls.dist(x, y, 2 * d + more), d - fine / 100, fine)) return ['line-more', ...(k ? tailOf(edges) : headOf(edges))];
    // 하향이면 벽이 가는 쪽의 오른쪽에 있다
    const ahead = side > 0 !== (a.way === 'up');
    lanes.push({ edges: ahead ? edges : reversed(edges), closed: c.closed, free: a.way === 'zig' && !c.closed });
  }
  yield;
  // ── 닿지 못하는 데 ──
  const near = new Walls(Math.max(a.dia / 2, fine) * 2, lanes.flatMap((l) => l.edges));
  const left: Left[] = [];
  for (const { edges: whole } of list) {
    // 못 미치게 한 두 끝은 세지 않는다
    const edges = spare ? stretched(whole, -spare, -spare)! : whole;
    let any = false;
    let run: { e: Edge; s: number; t: number }[] = [];
    const lack = (e: Edge, s: number): number => near.dist(...(pointAt(e, s) as [number, number])) - d;
    /** 이어진 데마다 가장 두꺼운 데 */
    const keep = (): void => {
      if (run.length) {
        const top = peak(run, a.dia / 8, lack);
        const [x, y] = pointAt(top.e, top.s);
        left.push({ x, y, t: top.t, neck: false });
      }
      run = [];
    };
    const put = (e: Edge, q: number): void => {
      const t = lack(e, q);
      if (t <= 2 * fine) {
        keep();
        any = true;
      } else run.push({ e, s: q, t });
    };
    for (const [k, e] of edges.entries()) {
      const n = Math.max(1, Math.ceil(lengthOf(e) / (a.dia / 8)));
      for (let i = 0; i <= n; i++) if (i < n || k === edges.length - 1) put(e, i / n);
      if (k % 256 === 255) yield;
    }
    if (!any) return ['tight', ...headOf(edges), a.dia];
    keep();
  }
  return { lanes, left: left.sort((p, q) => q.t - p.t) };
}

/** 선들의 차례와 저마다의 쪽 */
function* tour(lanes: readonly Lane[], layers: number, zig: boolean): Generator<void, Lane[]> {
  type Item = { l: Lane; a: P2; b: P2 };
  const flip = ({ l }: Item): Item => item({ ...l, edges: reversed(l.edges) });
  // 오가는 층이 짝수면 처음 끝으로 돌아온다. 닫힌 선은 어디서나 들고 나지만 처음 점으로 어림한다
  const item = (l: Lane): Item => ({ l, a: headOf(l.edges), b: l.closed || (zig && layers % 2 === 0) ? headOf(l.edges) : tailOf(l.edges) });
  const drawn = lanes.map(item);
  const cost = (l: readonly Item[]): number => l.reduce((q, x, k) => (k ? q + gapOf(l[k - 1]!.b, x.a) : 0), 0);
  // 왼쪽 앞에서 가까운 것부터
  const rest = [...drawn];
  let [x, y] = drawn.reduce(([u, v], i) => [Math.min(u, i.a[0], i.b[0]), Math.min(v, i.a[1], i.b[1])], [Infinity, Infinity]);
  let list: Item[] = [];
  while (rest.length) {
    let [best, far, turn] = [0, Infinity, false];
    for (const [k, i] of rest.entries()) {
      const d = gapOf(i.a, [x, y]);
      if (d < far - 1e-9) [best, far, turn] = [k, d, false];
      const e = i.l.free ? gapOf(tailOf(i.l.edges), [x, y]) : Infinity;
      if (e < far - 1e-9) [best, far, turn] = [k, e, true];
    }
    const [i] = rest.splice(best, 1) as [Item];
    list.push(turn ? flip(i) : i);
    [x, y] = list[list.length - 1]!.b;
    if (list.length % 64 === 63) yield;
  }
  const n = list.length;
  for (let round = 0; n > 2 && n <= FEW && round < ROUNDS; round++) {
    let better = false;
    const step = (k: number, l: readonly Item[]): number => (k > 0 && k < l.length ? gapOf(l[k - 1]!.b, l[k]!.a) : 0);
    // 이어진 몇 개를 거꾸로
    for (let i = 0; i < n; i++) {
      if (i % 32 === 31) yield;
      let [was, now, back] = [0, 0, [] as Item[]];
      for (let j = i; j < n; j++) {
        if (!list[j]!.l.free) break;
        const f = flip(list[j]!);
        if (j > i) {
          was += gapOf(list[j - 1]!.b, list[j]!.a);
          now += gapOf(f.b, back[0]!.a);
        }
        back = [f, ...back];
        const by = step(i, list) + was + step(j + 1, list) - (i ? gapOf(list[i - 1]!.b, back[0]!.a) : 0) - now - (j + 1 < n ? gapOf(back[back.length - 1]!.b, list[j + 1]!.a) : 0);
        if (by <= 1e-9) continue;
        list = [...list.slice(0, i), ...back, ...list.slice(j + 1)];
        better = true;
        break;
      }
    }
    // 하나를 다른 데로
    for (let i = 0; i < n; i++) {
      if (i % 32 === 31) yield;
      const [one, others] = [list[i]!, [...list.slice(0, i), ...list.slice(i + 1)]];
      const saved = step(i, list) + step(i + 1, list) - step(i, others);
      let best = { by: 1e-9, k: -1, it: one };
      for (const it of one.l.free ? [one, flip(one)] : [one])
        for (let k = 0; k <= others.length; k++) {
          const by = saved + step(k, others) - (k ? gapOf(others[k - 1]!.b, it.a) : 0) - (k < others.length ? gapOf(it.b, others[k]!.a) : 0);
          if (by > best.by) best = { by, k, it };
        }
      if (best.k < 0) continue;
      list = [...others.slice(0, best.k), best.it, ...others.slice(best.k)];
      better = true;
    }
    if (!better) break;
  }
  return (cost(list) <= cost(drawn) ? list : drawn).map((i) => i.l);
}

/**
 * 홈과 홈 사이(소재의 옆까지도)에 얇게 남는 살: 길을 따라가며 다른 길마다 따로, 사이가 가장 좁아지는 데. 그 사이를 또 다른 홈이 지나면 남는 살이 없다.
 * 공구 지름보다 두꺼운 것은 말하지 않는다
 */
function* ribs(lanes: readonly Lane[], a: LineAsk, r: number, fine: number): Generator<void, { x: number; y: number; t: number }[]> {
  const shelf = new Shelf<{ k: number; at: number }>(4 * r);
  const long = lanes.map((l) => l.edges.reduce((q, e) => q + lengthOf(e), 0));
  for (const [k, l] of lanes.entries()) {
    let at = 0;
    for (const e of l.edges) {
      shelf.add(e, { k, at });
      at += lengthOf(e);
    }
  }
  const covered = (x: number, y: number): boolean => shelf.near(x, y, r, (f) => distanceTo(f, x, y) < r - fine);
  type Gap = { x: number; y: number; t: number; mx: number; my: number };
  const out: { x: number; y: number; t: number }[] = [];
  let count = 0;
  for (const [k, l] of lanes.entries()) {
    /** 저쪽 길(소재의 옆은 -1)마다, 점의 번호 → 사이 */
    const rows = new Map<number, Map<number, Gap>>();
    const put = (to: number, i: number, g: Gap): void => {
      let m = rows.get(to);
      if (!m) rows.set(to, (m = new Map()));
      if (!(m.get(i)! && m.get(i)!.t <= g.t)) m.set(i, g);
    };
    let [at, i] = [0, 0];
    for (const [j, e] of l.edges.entries()) {
      const len = lengthOf(e);
      const n = Math.max(1, Math.ceil(len / (r / 2)));
      for (let q = 0; q <= n; q++) {
        if (q === n && j < l.edges.length - 1) break;
        i++;
        if (++count % 256 === 0) yield;
        const [x, y] = pointAt(e, q / n);
        const s = at + (len * q) / n;
        const edge = a.inside(x, y);
        if (edge > 0) put(-1, i, { x, y, t: edge - r, mx: x, my: y });
        shelf.near(x, y, 4 * r, (f, v) => {
          const d = distanceTo(f, x, y);
          if (d >= 4 * r) return false;
          // 제 곁의 토막: 길을 따라 멀지 않은 데는 같은 홈이다
          if (v.k === k) {
            const far = Math.abs(v.at + lengthOf(f) / 2 - s);
            if ((l.closed ? Math.min(far, long[k]! - far) : far) - lengthOf(f) / 2 < 2 * Math.PI * r) return false;
          }
          const [u, w] = footOn([f], x, y);
          put(v.k, i, { x, y, t: d - 2 * r, mx: (x + u) / 2, my: (y + w) / 2 });
          return false;
        });
      }
      at += len;
    }
    for (const [to, m] of rows) for (const [n, g] of m) if (g.t > fine && g.t < 2 * r && (m.get(n - 1)?.t ?? Infinity) >= g.t && (m.get(n + 1)?.t ?? Infinity) >= g.t && (to < 0 || !covered(g.mx, g.my))) out.push({ x: g.x, y: g.y, t: g.t });
  }
  const kept: typeof out = [];
  for (const [n, p] of out.sort((u, v) => u.t - v.t).entries()) {
    if (n % 256 === 255) yield;
    if (!kept.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 4 * r)) kept.push(p);
  }
  return kept;
}
