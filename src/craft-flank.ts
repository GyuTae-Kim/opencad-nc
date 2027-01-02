/**
 * 651차: 들어갔다 나오는 데(여유 홈 · 구면의 뒤쪽 · 뒤쪽의 모따기)를 날의 두 변이 살에 닿지 않는 데까지만 깎는 셈(순수 셈). 길로 만드는 것은 craft-turn.ts, 지은 글을 다시 읽어 변이 닿는지 재는 것은 craft-flank-check.ts다.
 *
 * 좌표는 craft-form.ts와 같다: (z, w)에서 살은 늘 w가 작은 쪽에 있다. 앞을 향한 날은 Z를 뒤집은 그림(flip)에서 척 쪽을 향한 날과 같은 셈으로 푼다.
 *
 * **날의 꼴**. 노즈의 원(반지름 r)에 접하는 두 변이 살의 반대쪽으로 벌어진다. 모두 사람이 넣는다:
 *
 * | 넣는 것 | 뜻 |
 * |---|---|
 * | 앞날의 각(lead) | 나아가는 쪽과 앞날 사이. 90도면 앞날이 축에 곧추서고, 작으면 나아가는 쪽으로 누워 곧추선 턱의 밑까지 가지 못한다 |
 * | 뒷날의 각(trail) | 깎은 겉(축)과 뒷날 사이. 180 − 앞날의 각 − 인서트의 꼭지각(backOf) |
 * | 뒷날과 살 사이에 둘 각(spare) | 비탈이 뒷날과 나란하면 날이 온 길이로 문지른다. 내려가는 길은 뒷날의 각보다 이만큼 완만하다 |
 * | 쓸 수 있는 길이(long) | 날 끝에서 변을 따라 잰 것. 그 위에는 홀더나 모르는 것이 있다고 본다: 살이 거기까지 오는 깊이로는 들어가지 않는다 |
 * | 홀더의 폭(hold) | 앞을 향한 날에서만. 날 끝에서 척 쪽으로 이만큼까지 홀더가 있다 |
 *
 * **닿는 데(reached)**: 꼭짓점이 그려진 겉의 위에 있는 날들이 쓸고 남긴 것 = 겉의 점마다 앞쪽에서 기울기 tan(trail − spare)로 내려온 것과, 앞의 가장 높은 데에서 변의 길이만큼 낮은 것 가운데 높은 쪽.
 * 앞날이 누웠으면 뒤쪽에서도 tan(lead)로 내려온다. 거기에 노즈의 원을 굴린 것이 깎는 길이다(craft-form.ts roadOver): 날은 원뿔과 원을 더한 꼴이라 차례로 해도 답이 같다.
 *
 * **층**(dive): 들어간 데는 층마다 바로 앞 층의 높이에서 tan(trail − spare)로 비스듬히 내려가, 길에 닿는 데까지 곧게 가고 물러난다. 그 비탈은 길보다 낮지 않고, 앞의 층이 이미 비운 데에서 시작하므로 아직 깎지 않은 턱을 뒷날로 밀지 않는다.
 *
 * 일의 양: 층 수 × 토막 수.
 */
import { climb, formAt, parted, type Dip } from './craft-form';
import { arcEdge, lineEdge, pointAt, type Edge } from './rest-curve';

export interface Lean {
  lead: number;
  trail: number;
  spare: number;
  long: number;
  hold: number;
}
const RAD = Math.PI / 180;
const TINY = 1e-7;
/** 인서트의 꼭지각과 앞날의 각에서 뒷날의 각 */
export const backOf = (lead: number, nose: number): number => 180 - lead - nose;
/** 내려갈 수 있는 기울기 */
export const dropOf = (l: Lean): number => Math.tan((l.trail - l.spare) * RAD);
/** 날 끝에서 잰, 뒷날이 닿는 높이 */
export const tallOf = (l: Lean): number => l.long * Math.sin(l.trail * RAD);
/** 652차: 앞을 향한 날의 끝에서 척 쪽으로 far만큼 간 데의 뒷날의 높이(날 끝에서) */
export const backAt = (l: Lean, r: number, far: number): number => r - r / Math.cos(l.trail * RAD) + (far - r) * Math.tan(l.trail * RAD);
/** 가장 뾰족한 귀에서 노즈까지의 거리가 반지름의 몇 배까지인가 */
export const sharpOf = (l: Lean): number => 1.05 / Math.sin(((180 - l.trail + l.spare - Math.min(90, l.lead)) * RAD) / 2);

/** Z를 뒤집는다(차례와 방향도). 두 번이면 제자리다 */
export const flip = (l: readonly Edge[]): Edge[] =>
  l.map((e): Edge => (e.r ? { ax: -e.bx, ay: e.by, bx: -e.ax, by: e.ay, cx: -e.cx, cy: e.cy, r: e.r, a0: Math.PI - e.a0 - e.sweep, sweep: e.sweep } : lineEdge(-e.bx, e.by, -e.ax, e.ay))).reverse();
/** 옮긴다 */
const moved = (l: readonly Edge[], dz: number, dw: number): Edge[] => l.map((e) => ({ ...e, ax: e.ax + dz, bx: e.bx + dz, ay: e.ay + dw, by: e.by + dw, ...(e.r ? { cx: e.cx + dz, cy: e.cy + dw } : {}) }));
/** 토막을 두 몫의 사이로 */
function cut(e: Edge, s0: number, s1: number): Edge {
  const [[ax, ay], [bx, by]] = [pointAt(e, s0), pointAt(e, s1)];
  return e.r ? { ...arcEdge(e.cx, e.cy, e.r, e.a0 + e.sweep * s0, e.sweep * (s1 - s0)), ax, ay, bx, by } : lineEdge(ax, ay, bx, by);
}
/** 한쪽으로만 바뀌는 값이 v를 지나는 몫 */
function shareOf(f: (s: number) => number, v: number): number {
  const up = f(1) > f(0);
  let [lo, hi] = [0, 1];
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < v === up) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
/** z가 [to, from]인 데만(끝의 곧추선 것은 뺀다) */
export function slice(l: readonly Edge[], from: number, to: number): Edge[] {
  return l.flatMap((e): Edge[] => {
    if (e.bx >= from - TINY || e.ax <= to + TINY) return [];
    const at = (s: number): number => pointAt(e, s)[0];
    const [s0, s1] = [e.ax > from + TINY ? shareOf(at, from) : 0, e.bx < to - TINY ? shareOf(at, to) : 1];
    return s0 || s1 < 1 ? [cut(e, s0, s1)] : [e];
  });
}
/** 두 겉 가운데 낮은 것 */
export function lower(a: readonly Edge[], b: readonly Edge[]): Edge[] {
  const over = (l: readonly Edge[]): Edge[] => l.map((e) => (e.r ? { ...arcEdge(e.cx, -e.cy, e.r, -e.a0, -e.sweep), ax: e.ax, ay: -e.ay, bx: e.bx, by: -e.by } : lineEdge(e.ax, -e.ay, e.bx, -e.by)));
  return over(climb([...over(a), ...over(b)], TINY, Infinity)!.edges);
}
/** 위의 겉이 아래의 겉보다 least 넘게 높은 데들. 두 겉의 꺾이는 데마다 나눠 본다 */
export function between(top: readonly Edge[], low: readonly Edge[], least: number): Dip[] {
  if (!top.length || !low.length) return [];
  const [from, to] = [Math.min(top[0]!.ax, low[0]!.ax), Math.max(top[top.length - 1]!.bx, low[low.length - 1]!.bx)];
  const marks = [...new Set([...top, ...low].flatMap((e) => [e.ax, e.bx]))].filter((z) => z <= from && z >= to).sort((p, q) => q - p);
  const out: Dip[] = [];
  const gap = (z: number): number => formAt(top, z) - formAt(low, z);
  for (let k = 0; k + 1 < marks.length; k++) {
    const [a, b] = [marks[k]!, marks[k + 1]!];
    if (a - b < 4 * TINY) continue;
    // 끝에서는 그 안쪽의 값을 본다. 두 겉이 토막의 가운데에서 서로 지나면 그 자리에서 나눈다
    const spots = Array.from({ length: 9 }, (_, i) => (i === 0 ? a - 2 * TINY : i === 8 ? b + 2 * TINY : a + ((b - a) * i) / 8)).map((z) => ({ z, t: gap(z) }));
    const nodes = [a];
    for (let i = 0; i < 8; i++) {
      const [p, q] = [spots[i]!, spots[i + 1]!];
      if (p.t > 0 === q.t > 0 || Math.max(p.t, q.t) <= least) continue;
      let [lo, hi] = [0, 1];
      for (let n = 0; n < 50; n++) {
        const mid = (lo + hi) / 2;
        if (gap(p.z + (q.z - p.z) * mid) > 0 === p.t > 0) lo = mid;
        else hi = mid;
      }
      nodes.push(p.z + (q.z - p.z) * hi);
    }
    nodes.push(b);
    for (let i = 0; i + 1 < nodes.length; i++) {
      const [c, d] = [nodes[i]!, nodes[i + 1]!];
      let best = { z: (c + d) / 2, t: gap((c + d) / 2) };
      for (const o of spots) if (o.z <= c && o.z >= d && o.t > best.t) best = o;
      if (!(best.t > least)) continue;
      let [lo, hi] = [Math.max(d + 2 * TINY, best.z - (a - b) / 8), Math.min(c - 2 * TINY, best.z + (a - b) / 8)];
      for (let n = 0; n < 40; n++) {
        const [p, q] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
        if (gap(p) < gap(q)) lo = p;
        else hi = q;
      }
      const mid = { z: (lo + hi) / 2, t: gap((lo + hi) / 2) };
      if (mid.t > best.t) best = mid;
      const was = out[out.length - 1];
      if (was && was.to === c) {
        was.to = d;
        if (best.t > was.t) [was.z, was.w, was.t] = [best.z, formAt(low, best.z), best.t];
      } else out.push({ from: c, to: d, z: best.z, w: formAt(low, best.z), t: best.t });
    }
  }
  return out;
}

interface Ground {
  /** 그려진 겉 */
  bare: readonly Edge[];
  /** 소재의 겉의 w */
  surface: number;
  /** 지금 겉에 남아 있는 살(앞을 향한 날이 들어가는 쪽) */
  skin: number;
  /** 앞의 가공이 깎은 겉(없으면 그려진 겉을 메운 것): 누운 앞날은 턱의 밑에 살을 더 남긴다 */
  was?: readonly Edge[] | null;
  /** 모양의 끝 너머에 살이 없다(이미 깎은 앞면을 물림) */
  open?: boolean;
  /** 652차: 모양의 끝 너머에 이미 깎여 있는 겉 */
  beyond?: readonly Edge[] | undefined;
}
/** 그려진 겉에서 이 날이 깎을 수 있는 데까지. 소재의 겉보다 높을 수 있다. tall = 날 끝에서 살이 있어도 되는 높이 */
export function reached({ bare, surface, skin, was, open, beyond }: Ground, l: Lean, front: boolean, tall = tallOf(l)): Edge[] {
  const [face, end] = [bare[0]!.ax, bare[bare.length - 1]!.bx];
  const k = dropOf(l);
  const filled = climb(bare)!.edges;
  const tail = bare[bare.length - 1]!.by;
  /** 모양의 끝 너머에 남아 있는 소재 */
  const stock = (far: number): Edge[] => (beyond ? [...beyond] : tail < surface - TINY ? [lineEdge(end, tail, end, surface), lineEdge(end, surface, end - far, surface)] : [lineEdge(end, tail, end - far, tail)]);
  /** 앞날이 누웠으면 나아가는 쪽의 살에서 그 기울기로 내려온 것까지 */
  const ahead = (q: readonly Edge[], beyond: readonly Edge[]): Edge[] => (l.lead >= 90 ? [...q] : flip(climb(flip([...q, ...beyond]), TINY, Math.tan(l.lead * RAD))!.edges));
  if (!front) return slice(ahead(climb([...bare, ...moved(filled, 0, -tall)], TINY, k)!.edges, open ? [] : stock(1)), face, end);
  // 척 쪽의 겉은 척으로 갈수록 높으므로, 홀더가 놓인 폭에서 가장 높은 데는 그 척 쪽 끝이다
  const roof = moved(beyond ? climb([...(was ?? bare), ...beyond])!.edges : [...(was ? climb(was)!.edges : filled), ...stock(l.hold + 1)], l.hold, skin - tall);
  const made = climb(flip([...bare, ...stock(1), ...roof]), TINY, k)!.edges;
  return slice(flip(ahead(made, [])), face, end);
}

/** 소재의 겉보다 낮아 깎을 것이 있는 한 데. open = 앞면에서 시작함(아니면 겉에서 내려간다), met = 끝이 겉에 비스듬히 닿아 끝남(아니면 곧추선 턱). on = 끝의 너머에 이미 깎여 있는 겉(652차 — 그러면 met이고, 끝의 턱도 edges에 든다) */
export interface Span {
  edges: Edge[];
  open: boolean;
  met: boolean;
  on?: readonly Edge[];
}
/** 겉을 소재의 겉에서 자른다. whole = 겉보다 높은 데는 겉으로 바꾼 전체(끝의 턱까지). beyond = 끝의 너머에 이미 깎여 있는 겉 */
export function spansOf(goal: readonly Edge[], surface: number, beyond?: readonly Edge[]): { spans: Span[]; whole: Edge[] } {
  const spans: Span[] = [];
  const whole: Edge[] = [];
  const high = surface - TINY;
  let now: Span | null = null;
  let first = true;
  const level = (ax: number, bx: number): void => {
    if (ax - bx < TINY) return;
    const was = whole[whole.length - 1];
    if (was && !was.r && was.ay === surface && was.by === surface) whole[whole.length - 1] = lineEdge(was.ax, surface, bx, surface);
    else whole.push(lineEdge(ax, surface, bx, surface));
  };
  const shut = (met: boolean, on?: readonly Edge[]): void => {
    if (!now) return;
    if (on) now.on = on;
    while (!on && now.edges.length && ((e) => e.ax - e.bx < TINY && e.by > e.ay)(now.edges[now.edges.length - 1]!)) {
      now.edges.pop();
      met = false;
    }
    now.met = met;
    if (now.edges.length) spans.push(now);
    now = null;
  };
  /** 나눈 원호는 다시 잇는다 */
  const add = (l: Edge[], e: Edge): void => {
    const was = l[l.length - 1];
    if (was?.r && e.r && Math.hypot(was.cx - e.cx, was.cy - e.cy) < TINY && Math.abs(was.r - e.r) < TINY && Math.sign(was.sweep) === Math.sign(e.sweep)) l[l.length - 1] = { ...was, bx: e.bx, by: e.by, sweep: was.sweep + e.sweep };
    else l.push(e);
  };
  const low = (e: Edge): void => {
    now ??= { edges: [], open: first, met: false };
    add(now.edges, e);
    add(whole, e);
  };
  for (const e of goal.flatMap((q) => parted(q))) {
    const [a, b] = [e.ay < high, e.by < high];
    const s = a !== b ? shareOf((t) => pointAt(e, t)[1], high) : 0;
    if (a && b) low(e);
    else if (a) {
      if (s > 1e-9) low(cut(e, 0, s));
      shut(true);
      if (s < 1 - 1e-9) level(pointAt(e, s)[0], e.bx);
    } else if (b) {
      if (s > 1e-9) level(e.ax, pointAt(e, s)[0]);
      if (s < 1 - 1e-9) low(cut(e, s, 1));
    } else level(e.ax, e.bx);
    first = false;
  }
  const end = goal[goal.length - 1];
  const next = beyond?.[0];
  if (beyond && end && next) {
    // 이미 깎인 겉으로 이어진다: 올라가는 끝의 턱까지는 이 물림의 것이고, 내려가면 너머의 것이다
    const step = Math.abs(next.ay - end.by) > TINY ? [lineEdge(end.bx, end.by, end.bx, next.ay)] : [];
    const up = next.ay > end.by && end.by < high;
    if (up) for (const e of step) low(e);
    const on = up ? [...beyond] : [...step, ...beyond];
    shut(true, on);
    return { spans, whole: [...whole, ...on] };
  }
  shut(false);
  // 모양의 끝 너머는 소재 그대로다
  const last = whole[whole.length - 1];
  if (last && last.by < high) whole.push(lineEdge(last.bx, last.by, last.bx, surface), lineEdge(last.bx, surface, last.bx - 1, surface));
  return { spans, whole };
}

/** 길이 높이 c보다 낮은 데들 [앞, 뒤]. [from, to]의 안에서만 */
export function under(road: readonly Edge[], c: number, from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  const put = (a: number, b: number): void => {
    const [p, q] = [Math.min(a, from), Math.max(b, to)];
    if (p - q < TINY) return;
    const was = out[out.length - 1];
    if (was && was[1] - p < 2 * TINY) was[1] = q;
    else out.push([p, q]);
  };
  for (const whole of road) {
    if (whole.bx > from || whole.ax < to) continue;
    for (const e of parted(whole)) {
      if (e.ax - e.bx < TINY) continue;
      const [a, b] = [e.ay < c, e.by < c];
      if (a && b) put(e.ax, e.bx);
      else if (a !== b) ((z) => (a ? put(e.ax, z) : put(z, e.bx)))(pointAt(e, shareOf((t) => pointAt(e, t)[1], c))[0]);
    }
  }
  return out;
}
/** [from, to]에서 가장 낮은 높이와 가장 높은 높이 */
export const lowestOn = (l: readonly Edge[], from: number, to: number): number => slice(l, from, to).reduce((v, e) => parted(e).reduce((q, o) => Math.min(q, o.ay, o.by), v), Infinity);
export const highestOn = (l: readonly Edge[], from: number, to: number): number => slice(l, from, to).reduce((v, e) => parted(e).reduce((q, o) => Math.max(q, o.ay, o.by), v), -Infinity);

/** 노즈의 가운데가 가는 자리. how 0 급속, 1 이송 */
type Hop = { how: 0 | 1; z: number; w: number };
/**
 * 들어간 데 [from, to]를 층으로. road = 노즈의 길, top = 지금 살의 겉에 닿는 높이, by = 층의 깊이, n = 층의 수(끝 층은 부르는 쪽이 길을 따라가 깎는다), k = 내려갈 기울기, high = 그 위로는 살이 없는 높이
 * needs = 그 높이의 층이 이 구간에서 깎을 것이 있는가
 */
export function dive(road: readonly Edge[], from: number, to: number, a: { top: number; by: number; n: number; k: number; gap: number; high: number; needs: (c: number, z0: number, z1: number) => boolean }, first = 1): { hops: Hop[]; passes: number } {
  const hops: Hop[] = [];
  let passes = 0;
  const go = (i: number, [p, q]: readonly [number, number], safe: number): void => {
    if (i >= a.n) return;
    const c = a.top - a.by * i;
    for (const [z0, z1] of under(road, c, p, q)) {
      let over = safe;
      if (a.needs(c, z0, z1)) {
        // 앞 층의 높이보다 gap만큼 위에서 그 비탈을 타고 곧장 내려간다: 곧게 내려가면 뒷날이 앞의 살을 누른다
        const was = Math.min(c + a.by + a.gap, a.high);
        const start = z0 + (was - c) / a.k;
        // 660차: 그 자리는 앞 층이 깎은 비탈 위일 수 있다. 급속은 비탈에서 gap만큼 못 미쳐 그치고 거기서부터 이송으로 닿는다
        const near = i > first ? Math.min(start, Math.max(q, p + a.gap / a.k - a.gap)) : start;
        const last = hops[hops.length - 1];
        if (!last || last.w < safe) hops.push({ how: 0, z: last?.z ?? near, w: safe });
        if (!(last && Math.abs(last.w - was) < TINY && last.z >= near && last.z < start)) hops.push({ how: 0, z: near, w: safe });
        if (safe > was + TINY) hops.push({ how: 0, z: near, w: was });
        if (near < start) hops.push({ how: 1, z: start, w: was });
        hops.push({ how: 1, z: z0, w: c }, { how: 1, z: z1, w: c });
        // 벽에서 떨어지며 물러난다. 내려올 수 있는 기울기보다 가파르게 오르면 앞의 비탈에 닿지 않는다
        hops.push({ how: 0, z: z1 + a.gap / Math.max(1, a.k), w: c + a.gap });
        passes++;
        over = c + a.gap;
      }
      go(i + 1, [z0, z1], over);
    }
  };
  go(first, [from, to], a.high);
  return { hops, passes };
}

/** 깎지 못하고 남은 데. front = 같은 각의 날이 앞을 향하면, flip = 부품을 돌려 물려 뒤에서 깎으면 다 깎이는가 */
interface Rest extends Dip {
  front: boolean;
  flip: boolean;
}
/** after = 다 깎은 뒤의 겉. 각을 넣지 않았으면(lean이 null) 뒤에서 오르기만 하는 데만 돌려 물려 깎을 수 있다고 안다 */
export function restOf(bare: readonly Edge[], after: readonly Edge[], surface: number, lean: Lean | null, least: number): Rest[] {
  const { whole } = spansOf(bare, surface);
  const left = between(after, whole, least);
  if (!left.length) return [];
  const turned = flip(bare);
  const from = lean ? between(reached({ bare, surface, skin: 0 }, { ...lean, hold: 0 }, true), whole, least) : null;
  const back = between(flip(lean ? reached({ bare: turned, surface, skin: 0, open: true }, lean, false) : climb(turned)!.edges), whole, least);
  const clear = (l: readonly Dip[], q: Dip): boolean => !l.some((o) => o.from > q.to + TINY && o.to < q.from - TINY);
  return left.map((q) => ({ ...q, front: !!from && clear(from, q), flip: clear(back, q) }));
}
