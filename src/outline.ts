/**
 * 648차: 도면의 선들을 윤곽으로(순수 셈) — 끝점 잇기, 겹쳐 그린 선, 벌어진 데와 갈라지는 데, 스스로 가로지르는 데, 안과 밖. 선을 읽는 것은 dxf.ts, 윤곽을 따라 깎는 길은 craft-draw.ts.
 *
 * - 두 끝이 넣은 거리 안에 **둘만** 있을 때만 잇는다. 가까운 것부터 차례로 잇고(짧은 토막의 두 끝이 한데 뭉치지 않게), 셋이 모이면 잇지 않고 자리를 말한다.
 * - 똑같이 겹쳐 그린 선은 하나만 쓰고 그 수를 말한다. 일부만 겹친 것은 자리를 말하고 그대로 둔다.
 * - 스스로 가로지르거나 되짚어 가는 고리는 안팎을 정할 수 없으므로 윤곽으로 쓰지 않는다.
 * - 656차: 셋이 모인 데에서도 같은 선종류의 둘만 만나면 그 둘을 잇는다. 부품의 귀에 숨은선이나 중심선이 닿은 도면에서 부품의 둘레를 잃지 않게 한다. 똑같이 겹쳐 그린 실선과 숨은선은 실선이다(under에 적는다).
 * - 안과 밖은 몇 겹 안에 들었는지로 권할 뿐이다(짝수 = 바깥 둘레, 홀수 = 포켓이나 구멍). 고르는 것은 사람이다.
 *
 * 일의 양: 토막 수 × 곁의 토막 수 + 고리 수의 제곱(네모로 먼저 거른다).
 */
import { Shelf, arcEdge, ballOf, distanceTo, headingAt, lengthOf, lineEdge, meets, pointAt, type Edge } from './rest-curve';

/** 곧은 것이나 원호 하나. 불룩함(bulge)은 도는 각의 4분의 1의 탄젠트, 반시계 + */
export interface Seg {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  bulge: number;
}
/** 이어진 채로 온 토막들(폴리선 하나, 곡선 하나). 낱개의 선이면 single */
export interface Run {
  layer: string;
  segs: Seg[];
  closed: boolean;
  single: boolean;
  /** 653차: 숨은선이나 중심선으로 그린 것 */
  dash?: 'hidden' | 'center';
}
export interface Outline {
  /** 도면을 다시 읽어도 같은 윤곽이면 같은 이름 */
  id: string;
  /** 반시계로 도는 토막들 */
  edges: Edge[];
  layer: string;
  area: number;
  length: number;
  box: [x0: number, y0: number, x1: number, y1: number];
  /** 온 원이면 가운데와 반지름 */
  circle: { x: number; y: number; r: number } | null;
  /** 몇 겹 안에 들었나와 바로 바깥의 윤곽(없으면 -1) */
  depth: number;
  parent: number;
  dash?: 'hidden' | 'center';
  /** 656차: 숨은선으로도 똑같이 그려져 있다 · 실선과 숨은선(중심선)이 섞여 이어졌다 */
  under?: true;
  mix?: true;
}
/** same = 똑같이 겹쳐 그림(하나만 씀), lap = 일부가 겹침, open = 벌어진 끝, fork = 셋 넘게 만남, cross = 스스로 가로지름, pair = 다른 윤곽을 가로지름 */
export type OutlineFault = 'same' | 'lap' | 'open' | 'fork' | 'cross' | 'pair';
interface OutlineNote {
  text: OutlineFault;
  x: number;
  y: number;
  /** open = 가장 가까운 다른 끝까지(없으면 Infinity) */
  gap: number;
}
/** 649차: 윤곽이 아닌 선 하나 — 닫히지 않았거나 스스로 가로지르는 것. 따라 깎기만 한다(craft-line.ts) */
export interface Strand {
  id: string;
  /** X가 작은 끝(같으면 Y가 작은 끝)에서 시작하는 토막들. 닫혔으면 그린 차례 */
  edges: Edge[];
  layer: string;
  length: number;
  box: [x0: number, y0: number, x1: number, y1: number];
  closed: boolean;
  dash?: 'hidden' | 'center';
}
export interface Outlines {
  loops: Outline[];
  /** 닫히지 않은 것(레이어마다 긴 것부터) */
  open: Strand[];
  notes: OutlineNote[];
}

export function segEdge(s: Seg): Edge {
  if (!s.bulge) return lineEdge(s.ax, s.ay, s.bx, s.by);
  const [dx, dy, b] = [s.bx - s.ax, s.by - s.ay, s.bulge];
  // 가운데는 현의 왼쪽으로 현 × (1 − b²) ÷ 4b
  const k = (1 - b * b) / (4 * b);
  const [cx, cy] = [(s.ax + s.bx) / 2 - dy * k, (s.ay + s.by) / 2 + dx * k];
  const e = arcEdge(cx, cy, Math.hypot(s.ax - cx, s.ay - cy), Math.atan2(s.ay - cy, s.ax - cx), 4 * Math.atan(b));
  return { ...e, ax: s.ax, ay: s.ay, bx: s.bx, by: s.by };
}
export const turned = (e: Edge): Edge => ({ ...e, ax: e.bx, ay: e.by, bx: e.ax, by: e.ay, a0: e.a0 + e.sweep, sweep: -e.sweep });
export const reversed = (l: readonly Edge[]): Edge[] => l.map(turned).reverse();
const flip = (s: Seg): Seg => ({ ax: s.bx, ay: s.by, bx: s.ax, by: s.ay, bulge: -s.bulge });
/** 원호가 뻗은 데까지 담는 네모 */
export function boxOf(l: readonly Edge[]): [number, number, number, number] {
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  const put = (x: number, y: number): void => {
    [b[0], b[1], b[2], b[3]] = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
  };
  for (const e of l) {
    put(e.ax, e.ay);
    put(e.bx, e.by);
    if (!e.r) continue;
    const [lo, hi] = [Math.min(e.a0, e.a0 + e.sweep), Math.max(e.a0, e.a0 + e.sweep)];
    for (let k = Math.ceil(lo / (Math.PI / 2)); k * (Math.PI / 2) < hi; k++) put(e.cx + e.r * Math.cos((k * Math.PI) / 2), e.cy + e.r * Math.sin((k * Math.PI) / 2));
  }
  return b;
}
/** 부호 있는 넓이(반시계 +) */
export function areaOf(l: readonly Edge[]): number {
  let a = 0;
  for (const e of l) a += (e.ax * e.by - e.bx * e.ay) / 2 + (e.r ? ((e.sweep - Math.sin(e.sweep)) * e.r * e.r) / 2 : 0);
  return a;
}
/** 점을 몇 바퀴 도나(반시계 +). 점이 고리 위에 있지 않을 때만 뜻이 있다 */
export function windingOf(l: readonly Edge[], x: number, y: number): number {
  let all = 0;
  for (const e of l) {
    const [ax, ay, bx, by] = [e.ax - x, e.ay - y, e.bx - x, e.by - y];
    let a = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
    if (e.r && Math.hypot(x - e.cx, y - e.cy) < e.r) {
      // 현과 원호 사이에 든 점은 현이 본 각에서 한 바퀴를 더 돈다
      const side = (e.bx - e.ax) * (y - e.ay) - (e.by - e.ay) * (x - e.ax);
      // 점이 꼭 현 위면(반원의 가운데) 어느 쪽인지는 원호가 안다
      if (Math.abs(side) <= 1e-12 * (e.r * e.r + x * x + y * y)) a = Math.sign(e.sweep) * Math.PI;
      else if (side * e.sweep < 0) a += Math.sign(e.sweep) * 2 * Math.PI;
    }
    all += a;
  }
  return Math.round(all / (2 * Math.PI));
}

/** 두 토막이 겹친 길이의 가운데(겹치지 않으면 null). 같은 직선이나 같은 원 위에 있을 때만 */
function lapOf(e: Edge, f: Edge, tol: number): [number, number] | null {
  if (!e.r !== !f.r || (e.r && (Math.hypot(e.cx - f.cx, e.cy - f.cy) > tol || Math.abs(e.r - f.r) > tol))) return null;
  const len = lengthOf(e);
  const n = 8;
  /** e 위의 점들 가운데 f에 붙은 것이 이어지면 */
  let run = 0;
  for (let k = 0; k <= n; k++) {
    const [x, y] = pointAt(e, k / n);
    if (distanceTo(f, x, y) < tol) {
      if (++run > 1 && len / n > 2 * tol) return pointAt(e, (k - 0.5) / n) as [number, number];
    } else run = 0;
  }
  return null;
}

/** join = 이 거리 안의 두 끝을 잇는다 */
export function* outlinesOf(runs: readonly Run[], join: number): Generator<void, Outlines> {
  const notes: OutlineNote[] = [];
  const note = (text: OutlineFault, x: number, y: number, gap = 0): void => void notes.push({ text, x, y, gap });
  const span = runs.reduce((m, r) => r.segs.reduce((q, s) => Math.max(q, Math.abs(s.ax), Math.abs(s.ay)), m), 1);
  /** 좌표를 적는 자리의 반올림 */
  const fine = Math.max(join / 1000, 1e-9 * span);
  const size = Math.max(join * 4, span / 200);

  // ── 똑같이 겹쳐 그린 것 ──
  const spots = new Shelf<number>(size);
  const kept: (Run & { under?: true })[] = [];
  const all: { s: Seg; run: number }[] = [];
  /** 그 토막과 같은 것이 이미 있는 것들의 번호 */
  const twins = (s: Seg): Set<number> => {
    const out = new Set<number>();
    const same = (a: Seg, b: Seg): boolean => Math.hypot(a.ax - b.ax, a.ay - b.ay) <= fine * 10 && Math.hypot(a.bx - b.bx, a.by - b.by) <= fine * 10 && Math.abs(a.bulge - b.bulge) * Math.hypot(a.bx - a.ax, a.by - a.ay) <= fine * 20;
    spots.near(s.ax, s.ay, fine * 10, (_, k) => {
      if (same(s, all[k]!.s)) out.add(all[k]!.run);
      return false;
    });
    return out;
  };
  // 폴리선을 먼저 담는다: 폴리선의 변 위에 다시 그은 낱개의 선은 버리는 쪽이다
  for (const single of [false, true])
    for (const [i, r] of runs.entries()) {
      if (r.single !== single) continue;
      if (i % 512 === 511) yield;
      const segs = r.segs.filter((s) => Math.hypot(s.bx - s.ax, s.by - s.ay) > fine / 10 || Math.abs(s.bulge) > 1e3);
      if (!segs.length) continue;
      // 맞닿은 네모들처럼 변마다 다른 것과 겹친 폴리선은 다른 윤곽이다: 한 것과 통째로 같을 때만
      let same = twins(segs[0]!);
      for (const s of segs.slice(1)) if (same.size) same = ((q) => new Set([...same].filter((x) => q.has(x))))(twins(s));
      if (same.size) {
        note('same', segs[0]!.ax, segs[0]!.ay);
        // 실선이 숨은선을 가린다
        const twin = kept[[...same][0]!]!;
        if (twin.dash !== r.dash && !(twin.dash && r.dash)) {
          if ((twin.dash ?? r.dash) === 'hidden') twin.under = true;
          delete twin.dash;
        }
        continue;
      }
      for (const s of segs) {
        spots.add(lineEdge(s.ax, s.ay, s.ax, s.ay), all.length);
        all.push({ s, run: kept.length });
        spots.add(lineEdge(s.bx, s.by, s.bx, s.by), all.length);
        all.push({ s: flip(s), run: kept.length });
      }
      kept.push({ ...r, segs });
    }

  // ── 잇기 ──
  /** 이어진 토막들. 끝 0 = 처음, 1 = 끝 */
  const chains: { segs: Seg[]; layer: string; closed: boolean; dead: boolean; dash: Run['dash']; under: boolean; mix: boolean }[] = kept.map((r) => ({ segs: r.segs.slice(), layer: r.layer, closed: r.closed, dead: false, dash: r.dash, under: !!r.under, mix: false }));
  const endOf = (c: number, end: 0 | 1): [number, number] => ((l) => (end ? [l[l.length - 1]!.bx, l[l.length - 1]!.by] : [l[0]!.ax, l[0]!.ay]))(chains[c]!.segs);
  /** 여기서는 잇지 않는다(셋 넘게 모인 끝) */
  const stuck = new Set<string>();
  const forks: [number, number][] = [];
  type End = { c: number; end: 0 | 1; x: number; y: number };
  const longOf = (c: number): number => chains[c]!.segs.reduce((q, s) => q + lengthOf(segEdge(s)), 0);
  for (const [step, reach] of [fine, fine * 10, fine * 100, Math.max(join, fine)].entries()) {
    if (step && reach > join) continue;
    for (;;) {
      yield;
      const heads = new Shelf<End>(size);
      const ends: End[] = [];
      chains.forEach((c, k) => {
        if (c.closed || c.dead) return;
        for (const end of [0, 1] as const) {
          const [x, y] = endOf(k, end);
          ends.push({ c: k, end, x, y });
          heads.add(lineEdge(x, y, x, y), ends[ends.length - 1]!);
        }
      });
      let joined = false;
      const used = new Set<number>();
      /** 그 끝에서 이을 만한 다른 끝들. 짧은 토막의 두 끝이 함께 들면 가까운 것만 */
      const nearOf = (e: End): End[] => {
        const got: End[] = [];
        const far = (v: End): number => Math.hypot(v.x - e.x, v.y - e.y);
        heads.near(e.x, e.y, reach, (_, v) => {
          if ((v.c === e.c && v.end === e.end) || far(v) > reach) return false;
          const k = got.findIndex((q) => q.c === v.c);
          if (k < 0) got.push(v);
          else if (far(v) < far(got[k]!)) got[k] = v;
          return false;
        });
        return got.length > 1 && longOf(e.c) <= 3 * reach ? got.filter((v) => v.c !== e.c) : got;
      };
      /** 셋 넘게 모인 데에서 같은 선종류의 둘만 만나면 그 짝만. 저만 다른 선종류이고 나머지에 짝이 있으면 이을 것이 없다 */
      const matesOf = (e: End): End[] => {
        const near = nearOf(e);
        const kind = (v: End): Run['dash'] => chains[v.c]!.dash;
        const own = near.filter((v) => kind(v) === kind(e));
        return near.length < 2 || own.length === near.length ? near : own.length === 1 ? own : !own.length && near.some((v, k) => near.some((w, j) => j > k && kind(w) === kind(v))) ? [] : near;
      };
      for (const e of ends) {
        if (used.has(e.c) || stuck.has(`${e.c} ${e.end}`)) continue;
        let near = matesOf(e);
        if (!near.length) continue;
        // 저쪽 끝에서 보면 둘이 넘을 수 있다
        if (near.length === 1 && !used.has(near[0]!.c)) near = ((l) => (l.length > 1 ? l : near))(matesOf(near[0]!).filter((v) => v.c !== near[0]!.c));
        // 저쪽 끝은 같은 선종류의 다른 것과 이어진다
        if (near.length === 1 && near[0]!.c !== e.c && chains[near[0]!.c]!.dash !== chains[e.c]!.dash && !matesOf(near[0]!).some((v) => v.c === e.c && v.end === e.end)) continue;
        if (near.length > 1) {
          if (!forks.some(([x, y]) => Math.hypot(x - e.x, y - e.y) <= 2 * reach)) forks.push([e.x, e.y]);
          for (const v of [e, ...near]) stuck.add(`${v.c} ${v.end}`);
          continue;
        }
        const [v] = near as [(typeof near)[0]];
        if (used.has(v.c) || stuck.has(`${v.c} ${v.end}`)) continue;
        const [mx, my] = [(e.x + v.x) / 2, (e.y + v.y) / 2];
        const [a, b] = [chains[e.c]!, chains[v.c]!];
        // e의 끝이 뒤, v의 끝이 앞이 되게
        const set = (l: Seg[], end: 0 | 1): void => {
          const k = end ? l.length - 1 : 0;
          l[k] = end ? { ...l[k]!, bx: mx, by: my } : { ...l[k]!, ax: mx, ay: my };
        };
        if (e.c === v.c) {
          // 한 토막짜리 선의 두 끝이 거리 안에 있을 뿐이면 고리가 아니다
          if (longOf(e.c) <= 3 * reach) continue;
          set(a.segs, 0);
          set(a.segs, 1);
          a.closed = true;
        } else {
          const l = e.end ? a.segs : a.segs.map(flip).reverse();
          const r = v.end ? b.segs.map(flip).reverse() : b.segs;
          set(l, 1);
          set(r, 0);
          a.segs = [...l, ...r];
          b.dead = true;
          a.mix ||= b.mix || a.dash !== b.dash;
          a.under &&= b.under;
          if (a.mix) a.dash = undefined;
          used.add(v.c);
          // 남은 두 끝의 이름이 바뀐다
          const keep = [stuck.has(`${e.c} ${1 - e.end}`), stuck.has(`${v.c} ${1 - v.end}`)];
          for (const end of [0, 1]) {
            stuck.delete(`${e.c} ${end}`);
            stuck.delete(`${v.c} ${end}`);
            if (keep[end]) stuck.add(`${e.c} ${end}`);
          }
        }
        used.add(e.c);
        joined = true;
      }
      if (!joined) break;
    }
  }
  for (const [x, y] of forks) note('fork', x, y);

  // ── 닫힌 것과 벌어진 것 ──
  const open: Strand[] = [];
  /** 이은 차례와 그린 방향이 달라도 같은 쪽을 처음으로: 왼쪽과 오른쪽이 여기서 정해진다 */
  const strand = (l: Edge[], layer: string, closed: boolean, dash: Run['dash']): void => {
    const [a, b] = [l[0]!, l[l.length - 1]!];
    const by = b.bx - a.ax;
    const back = !closed && (Math.abs(by) > 10 * fine ? by < 0 : b.by < a.ay);
    const edges = back ? reversed(l) : l;
    const [box, length] = [boxOf(edges), edges.reduce((q, e) => q + lengthOf(e), 0)];
    const z = edges[edges.length - 1]!;
    // 네모의 두 대각선은 크기와 길이가 같다: 두 끝까지 이름에
    open.push({ id: ['-', ...[...box, length, edges[0]!.ax, edges[0]!.ay, z.bx, z.by].map((v) => v.toFixed(3))].join(' '), edges, layer, length, box, closed, ...(dash ? { dash } : {}) });
  };
  const made: { edges: Edge[]; layer: string; dash: Run['dash']; under: boolean; mix: boolean }[] = [];
  const tips: { x: number; y: number; c: number }[] = [];
  for (const [k, c] of chains.entries()) {
    if (c.dead) continue;
    const edges = c.segs.map(segEdge).filter((e) => lengthOf(e) > fine / 10);
    if (!edges.length) continue;
    if (c.closed) made.push({ edges, layer: c.layer, dash: c.dash, under: c.under, mix: c.mix });
    else {
      strand(edges, c.layer, false, c.dash);
      for (const end of [0, 1] as const) if (!stuck.has(`${k} ${end}`)) tips.push(((p) => ({ x: p[0], y: p[1], c: k }))(endOf(k, end)));
    }
  }
  // 653차: X의 차례로 늘어놓고 곁에서부터 본다. 전에는 끝마다 모든 끝과 견주어, 벌어진 선이 2만 개인 도면을 잇는 데 1분이 걸렸다
  const byX = tips.map((_, i) => i).sort((a, b) => tips[a]!.x - tips[b]!.x);
  const rank = new Int32Array(tips.length);
  byX.forEach((i, k) => (rank[i] = k));
  /** 이미 말한 끝의 벌어진 거리(아직이면 -1) */
  const told = new Float64Array(tips.length).fill(-1);
  for (const [i, t] of tips.entries()) {
    if (i % 256 === 255) yield;
    /** X가 by 안인 다른 끝들을 가까운 차례로. 거짓을 돌려주면 그쪽은 그친다 */
    const around = (see: (q: (typeof tips)[number], j: number, dx: number) => boolean): void => {
      for (const way of [-1, 1]) for (let k = rank[i]! + way; k >= 0 && k < byX.length && see(tips[byX[k]!]!, byX[k]!, Math.abs(tips[byX[k]!]!.x - t.x)); k += way);
    };
    let gap = Infinity;
    around((q, _, dx) => {
      if (dx > gap) return false;
      gap = Math.min(gap, Math.hypot(q.x - t.x, q.y - t.y));
      return true;
    });
    // 벌어진 한 곳을 두 끝에서 두 번 말하지 않는다
    let twice = false;
    around((q, j, dx) => {
      if (twice || dx > gap + 1e-9) return false;
      twice = told[j]! >= 0 && Math.abs(told[j]! - gap) < 1e-9 && Math.hypot(q.x - t.x, q.y - t.y) <= gap + 1e-9;
      return true;
    });
    if (twice) continue;
    told[i] = Number.isFinite(gap) ? gap : -1;
    note('open', t.x, t.y, gap);
  }

  // ── 스스로 가로지르는 고리 ──
  const loops: Outline[] = [];
  const seen: { edges: Edge[]; area: number; length: number; loop: Outline }[] = [];
  for (const { edges: l, layer, dash, under, mix } of made) {
    yield;
    const shelf = new Shelf<number>(Math.max(size, (l.reduce((q, e) => q + lengthOf(e), 0) / l.length) * 1.5));
    l.forEach((e, k) => shelf.add(e, k));
    let hit: [number, number] | null = null;
    for (const [k, e] of l.entries()) {
      if (k % 128 === 127) yield;
      shelf.near(...ballOf(e), (f, j) => {
        if (j <= k) return false;
        const next = j === k + 1 || (k === 0 && j === l.length - 1);
        for (const [s] of meets(e, f)) {
          const [x, y] = pointAt(e, s);
          // 이웃한 토막이 함께 쓰는 끝점(둘뿐인 고리면 두 끝 모두)
          if (next && ((j === k + 1 && Math.hypot(x - e.bx, y - e.by) <= join) || (k === 0 && j === l.length - 1 && Math.hypot(x - e.ax, y - e.ay) <= join))) continue;
          hit = [x, y];
          return true;
        }
        hit = lapOf(e, f, fine * 10);
        return !!hit;
      });
      if (hit) break;
    }
    if (hit) {
      note('cross', hit[0], hit[1]);
      strand(l, layer, true, dash);
      continue;
    }
    const area = areaOf(l);
    const edges = area < 0 ? reversed(l) : l;
    const length = l.reduce((q, e) => q + lengthOf(e), 0);
    // 토막을 다르게 나눠 그린 같은 고리(원 위에 두 원호로 다시 그린 원)
    const again = seen.find((q) => Math.abs(q.area - Math.abs(area)) <= 10 * fine * length && Math.abs(q.length - length) <= 10 * fine * l.length + 1e-9 && edges.every((e) => [0.25, 0.75].every((s) => ((p) => q.edges.some((f) => distanceTo(f, p[0], p[1]) <= 20 * fine))(pointAt(e, s)))));
    if (again) {
      note('same', edges[0]!.ax, edges[0]!.ay);
      const o = again.loop;
      if (o.dash !== dash && !(o.dash && dash)) {
        if ((o.dash ?? dash) === 'hidden') o.under = true;
        delete o.dash;
      }
      continue;
    }
    const box = boxOf(edges);
    const [c] = edges as [Edge];
    const round = c.r > 0 && edges.every((e) => e.r > 0 && Math.abs(e.r - c.r) <= 20 * fine && Math.hypot(e.cx - c.cx, e.cy - c.cy) <= 20 * fine) ? { x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, r: (box[2] - box[0]) / 4 + (box[3] - box[1]) / 4 } : null;
    const loop: Outline = { id: [...box, length].map((v) => v.toFixed(3)).join(' '), edges, layer, area: Math.abs(area), length, box, circle: round, depth: 0, parent: -1, ...(dash ? { dash } : {}), ...(under ? { under: true } : {}), ...(mix ? { mix: true } : {}) };
    loops.push(loop);
    seen.push({ edges, area: Math.abs(area), length, loop });
  }

  // ── 차례와 안팎: 큰 것부터. 크기가 같은 것(같은 구멍 여럿)은 왼쪽에서 오른쪽으로 ──
  loops.sort((a, b) => b.area - a.area);
  for (let k = 0; k < loops.length; ) {
    let n = k + 1;
    while (n < loops.length && loops[n - 1]!.area - loops[n]!.area <= 1e-6 * loops[k]!.area) n++;
    const same = loops.slice(k, n).sort((a, b) => a.box[0] - b.box[0] || a.box[1] - b.box[1]);
    for (const [i, q] of same.entries()) loops[k + i] = q;
    k = n;
  }
  for (const [k, a] of loops.entries()) {
    if (k % 64 === 63) yield;
    for (let j = k - 1; j >= 0; j--) {
      const b = loops[j]!;
      if (a.box[0] > b.box[2] || a.box[2] < b.box[0] || a.box[1] > b.box[3] || a.box[3] < b.box[1]) continue;
      // 가로지르나: 맞닿기만 한 것은 아니다
      let hit: [number, number] | null = null;
      for (const e of a.edges) {
        for (const f of b.edges) {
          for (const [s, t] of meets(e, f)) {
            if (hit || !crosses(e, s, f, t, a.edges, b.edges, join)) continue;
            hit = pointAt(e, s) as [number, number];
          }
        }
        if (hit) break;
      }
      if (hit) {
        note('pair', hit[0], hit[1]);
        continue;
      }
      // 점 하나는 맞닿은 데일 수 있다: 여럿에서 물어 더 많은 쪽
      let votes = 0;
      const n = Math.min(9, a.edges.length * 3);
      for (let i = 0; i < n; i++) {
        const [x, y] = pointAt(a.edges[Math.floor((i * a.edges.length) / n)]!, 0.2 + 0.3 * (i % 3));
        if (b.edges.some((f) => distanceTo(f, x, y) < 10 * fine)) continue;
        votes += windingOf(b.edges, x, y) ? 1 : -1;
      }
      if (votes > 0) {
        a.depth++;
        if (a.parent < 0) a.parent = j;
      }
    }
  }
  // 일부만 겹친 선: 윤곽 위에 길이가 다르게 다시 그은 것
  const lines = new Shelf<number>(size);
  const rows = [...loops.flatMap((l, k) => l.edges.map((e) => ({ e, k }))), ...open.flatMap((l, k) => l.edges.map((e) => ({ e, k: -1 - k })))];
  for (const [i, { e, k }] of rows.entries()) {
    if (i % 256 === 255) yield;
    let hit: [number, number] | null = null;
    lines.near(...ballOf(e), (f, j) => {
      if (rows[j]!.k !== k) hit = lengthOf(e) < lengthOf(f) ? lapOf(e, f, fine * 10) : lapOf(f, e, fine * 10);
      return !!hit;
    });
    if (hit) note('lap', hit[0], hit[1]);
    lines.add(e, i);
  }
  const ranks = new Map<string, number>();
  for (const l of open) if (!ranks.has(l.layer)) ranks.set(l.layer, ranks.size);
  return { loops, open: open.sort((a, b) => ranks.get(a.layer)! - ranks.get(b.layer)! || b.length - a.length), notes };
}
/** 두 고리가 그 점에서 정말 가로지르나(맞닿기만 한 것은 아니다): 점의 앞뒤가 서로 다른 쪽에 있다 */
export function crosses(e: Edge, s: number, f: Edge, t: number, a: readonly Edge[], b: readonly Edge[], tol: number): boolean {
  const near = Math.max(tol, 1e-6 * a.reduce((q, x) => q + lengthOf(x), 0));
  /** 고리를 따라 앞이나 뒤로 가다가 다른 고리에서 near보다 멀어진 첫 점 */
  const away = (l: readonly Edge[], from: Edge, at: number, other: readonly Edge[], dir: 1 | -1): [number, number] | null => {
    const n = l.length;
    let k = l.indexOf(from);
    let q = at;
    for (let i = 0; i <= n; i++) {
      const x = l[k]!;
      for (let j = 1; j <= 16; j++) {
        const [u, v] = pointAt(x, dir > 0 ? q + ((1 - q) * j) / 16 : q - (q * j) / 16);
        if (other.every((y) => distanceTo(y, u, v) > near)) return [u, v];
      }
      k = (k + dir + n) % n;
      q = dir > 0 ? 0 : 1;
    }
    return null;
  };
  const inside = (l: readonly Edge[], o: readonly Edge[], from: Edge, at: number): boolean => {
    const [p, q] = [away(l, from, at, o, 1), away(l, from, at, o, -1)];
    return !!p && !!q && (windingOf(o, ...p) !== 0) !== (windingOf(o, ...q) !== 0);
  };
  return inside(a, b, e, s) || inside(b, a, f, t);
}
/** 옮기고 돌린 것: (bx, by)가 원점으로, 그 둘레로 turn(라디안)만큼 */
export function placed(l: readonly Edge[], bx: number, by: number, turn: number): Edge[] {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const at = (x: number, y: number): [number, number] => [(x - bx) * c - (y - by) * s, (x - bx) * s + (y - by) * c];
  return l.map((e) => {
    const [[ax, ay], [qx, qy], [cx, cy]] = [at(e.ax, e.ay), at(e.bx, e.by), e.r ? at(e.cx, e.cy) : [0, 0]];
    return { ax, ay, bx: qx, by: qy, cx: cx!, cy: cy!, r: e.r, a0: e.r ? e.a0 + turn : 0, sweep: e.sweep };
  });
}
/** 토막이 이어지는 데의 꺾임(라디안, 왼쪽 +) */
export const bendAt = (e: Edge, f: Edge): number => ((p, q) => Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1]))(headingAt(e, 1), headingAt(f, 0));
