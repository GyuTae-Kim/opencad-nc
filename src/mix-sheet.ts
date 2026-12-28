/**
 * 644차: 판 하나에 크기가 다른 네모를 섞어 놓기(순수 셈 — 무엇을 몇 장 살지는 src/mix.ts, 화면은 src/app/mix-ui.ts). 길이는 모두 mm다.
 *
 * - **톱질**: 톱은 끝에서 끝까지 지나간다. 그런 배치는 모두 두 묶음을 옆으로 붙이거나 위로 붙이는 것을 되풀이해 만들어진다. 토막과 판에 톱날 폭을 하나씩 더해 두면 톱날이 사라진다(src/buy.ts Nester와 같다).
 * - **모두 대어 보기**(Boxes): 부품마다의 개수의 짝마다, 그만큼을 담는 가장 작은 네모들(폭 × 길이 — 어느 하나가 다른 것보다 폭도 길이도 크지 않은 것)을 작은 짝부터 만든다. 짝 하나는 더 작은 두 짝을 붙인 것뿐이라, 만든 네모가 판에 들어가는 짝이 톱질로 낼 수 있는 섞음의 모두다.
 * - **짝이 너무 많으면**(MOST_SETS · limit): 판을 가로지르는 줄을 하나씩 값지게 채운다. 줄 안에서는 낮은 토막을 쌓는다. 이 답은 되는 배치지만 가장 나은 것인지는 모르므로, 위 한계는 넓이로 잡는다.
 *
 * 일의 양: 짝 하나를 둘로 나누는 방법의 수 × 네모의 수의 곱(limit까지), 줄은 판의 길이 ÷ 토막 × 높이의 가짓수 × ROW_NODES.
 */

const EPS = 1e-6;
/** 표에 담는 부품 개수의 짝과, 줄 하나를 채우며 견주는 수 */
const MOST_SETS = 150_000;
const ROW_NODES = 300;

/** 부품을 놓는 한 방법: 폭 쪽 · 길이 쪽(톱날을 더한 것)과, 두께로 놓은 치수(src/buy.ts Fit.axis) */
export interface Turn {
  w: number;
  h: number;
  axis: number;
}
/** 놓은 토막 하나. 자리는 못 쓰는 둘레의 안쪽 귀에서, 크기는 톱날을 뺀 것 */
interface Laid {
  part: number;
  x: number;
  y: number;
  w: number;
  h: number;
  axis: number;
}
/** 짝을 담는 네모와 그것을 만든 법: 토막 하나이거나, a의 옆(x)이나 위(y)에 b를 붙인 것 */
interface Box {
  w: number;
  h: number;
  of: { part: number; axis: number } | { way: 'x' | 'y'; a: Box; b: Box };
}
interface Table {
  most: readonly number[];
  step: number[];
  /** 짝의 번호 → 네모들(판 어디에도 들지 않으면 없음) */
  sets: (Box[] | undefined)[];
}

/** 같은 두께의 판들이 함께 쓰는 표 */
export class Boxes {
  private readonly tables: Table[] = [];
  private readonly failed = new Set<string>();
  constructor(
    readonly turns: readonly (readonly Turn[])[],
    /** 판들의 폭과 길이(톱날을 더한 것) */
    readonly rooms: [number, number][],
    readonly limit: number,
  ) {}
  /** 그 개수까지를 담은 표(있으면) */
  find(most: readonly number[]): Table | null {
    return this.tables.find((t) => t.most.every((n, j) => n >= most[j]!)) ?? null;
  }
  *prepare(most: readonly number[]): Generator<void, void> {
    const key = most.join();
    if (this.find(most) || this.failed.has(key)) return;
    const t = yield* this.make(most);
    if (t) this.tables.push(t);
    else this.failed.add(key);
  }
  private *make(most: readonly number[]): Generator<void, Table | null> {
    const m = most.length;
    const size = most.reduce((n, v) => n * (v + 1), 1);
    if (size > Math.min(MOST_SETS, this.limit)) return null;
    const step = most.map((_, j) => most.slice(0, j).reduce((n, v) => n * (v + 1), 1));
    const sets: (Box[] | undefined)[] = new Array<Box[] | undefined>(size);
    const fits = (w: number, h: number): boolean => this.rooms.some(([W, L]) => w <= W + EPS && h <= L + EPS);
    const add = (l: Box[], w: number, h: number, of: Box['of']): void => {
      if (l.some((b) => b.w <= w + EPS && b.h <= h + EPS) || !fits(w, h)) return;
      let k = 0;
      for (const b of l) if (!(w <= b.w + EPS && h <= b.h + EPS)) l[k++] = b;
      l.length = k;
      l.push({ w, h, of });
    };
    const q = most.map(() => 0);
    let [work, rest] = [0, 0];
    for (let at = 1; at < size; at++) {
      for (let j = m - 1, v = at; j >= 0; j--) v -= (q[j] = Math.floor(v / step[j]!)) * step[j]!;
      const out: Box[] = [];
      const one = q.reduce((n, v) => n + v, 0) === 1 ? q.indexOf(1) : -1;
      if (one >= 0) for (const t of this.turns[one]!) add(out, t.w, t.h, { part: one, axis: t.axis });
      else {
        // 둘로 나누는 방법 모두: a의 번호가 b보다 크지 않은 것만(나머지는 자리만 바꾼 같은 것)
        const p = most.map(() => 0);
        let a = 0;
        for (;;) {
          let j = 0;
          while (j < m && p[j] === q[j]) {
            a -= p[j]! * step[j]!;
            p[j++] = 0;
          }
          if (j === m) break;
          p[j]!++;
          a += step[j]!;
          work++;
          if (a > at - a) continue;
          const [A, B] = [sets[a], sets[at - a]];
          if (!A || !B) continue;
          work += 2 * A.length * B.length;
          for (const x of A)
            for (const y of B) {
              add(out, x.w + y.w, Math.max(x.h, y.h), { way: 'x', a: x, b: y });
              add(out, Math.max(x.w, y.w), x.h + y.h, { way: 'y', a: x, b: y });
            }
        }
      }
      if (out.length) sets[at] = out;
      if (work - rest > 2e5) {
        if (work > this.limit) return null;
        rest = work;
        yield;
      }
    }
    return { most: [...most], step, sets };
  }
}

/** 판 한 가지 */
export class Plate {
  private readonly tops = new Map<Table, number[][]>();
  /** 줄로 채운 배치: 섞음의 글 → 토막들 */
  private readonly rows = new Map<string, { q: number[]; laid: Laid[] }>();
  readonly area: number;
  /** 부품마다의 가장 작은 넓이(놓는 방법에 따라 다를 수 있다) */
  readonly sizes: number[];
  constructor(
    readonly boxes: Boxes,
    readonly W: number,
    readonly L: number,
    private readonly kerf: number,
  ) {
    this.area = W * L;
    this.sizes = boxes.turns.map((l) => l.reduce((v, t) => (this.goes(t) ? Math.min(v, t.w * t.h) : v), Infinity));
  }
  private goes(t: { w: number; h: number }): boolean {
    return t.w <= this.W + EPS && t.h <= this.L + EPS;
  }
  private holds(t: Table, q: readonly number[]): Box[] {
    return (t.sets[q.reduce((n, v, j) => n + v * t.step[j]!, 0)] ?? []).filter((b) => this.goes(b));
  }
  /** 더 넣을 수 없을 때까지 채운 섞음 모두. 표가 없으면 null */
  fills(most: readonly number[]): number[][] | null {
    const t = this.boxes.find(most);
    if (!t) return null;
    const full = (q: readonly number[], top: readonly number[]): boolean => q.every((n, j) => n >= top[j]! || !this.holds(t, q.map((v, k) => (k === j ? v + 1 : v))).length);
    let tops = this.tops.get(t);
    if (!tops) {
      tops = [];
      for (let at = 1; at < t.sets.length; at++) {
        if (!t.sets[at]?.some((b) => this.goes(b))) continue;
        const q = t.most.map((n, j) => Math.floor(at / t.step[j]!) % (n + 1));
        if (full(q, t.most)) tops.push(q);
      }
      this.tops.set(t, tops);
    }
    if (most.every((n, j) => n === t.most[j])) return tops;
    const seen = new Set<string>();
    return tops
      .map((q) => q.map((n, j) => Math.min(n, most[j]!)))
      .filter((q) => {
        const key = q.join();
        return q.some((n) => n) && !seen.has(key) && !!seen.add(key) && full(q, most);
      });
  }
  /** 값 y로 가장 값진 섞음과, 그보다 값질 수 없는 위 한계 */
  richest(y: readonly number[], most: readonly number[]): { q: number[]; value: number; bound: number } {
    const worth = (q: readonly number[]): number => q.reduce((n, v, j) => n + v * Math.max(0, y[j]!), 0);
    const all = this.fills(most);
    if (all) {
      let [q, value] = [most.map(() => 0), 0];
      for (const p of all) {
        const v = worth(p);
        if (v > value + 1e-12) [q, value] = [p, v];
      }
      return { q, value, bound: value };
    }
    const q = this.strips(y, most);
    // 넓이만으로 채운 한계: 값이 넓이에 견줘 큰 것부터, 마지막 것은 조각으로
    let [room, bound] = [this.area, 0];
    for (const j of most.map((_, j) => j).filter((j) => y[j]! > 0 && this.sizes[j]! < Infinity).sort((a, b) => y[b]! / this.sizes[b]! - y[a]! / this.sizes[a]!)) {
      const n = Math.min(most[j]!, (room + EPS) / this.sizes[j]!);
      bound += n * y[j]!;
      if ((room -= n * this.sizes[j]!) <= EPS) break;
    }
    return { q, value: worth(q), bound: Math.max(bound, worth(q)) };
  }
  /** 가로지르는 줄로 채우기: 두 방향 가운데 값진 것 */
  private strips(y: readonly number[], most: readonly number[]): number[] {
    let best: { q: number[]; laid: Laid[]; value: number } | null = null;
    for (const way of ['x', 'y'] as const) {
      const [span, tall] = way === 'x' ? [this.W, this.L] : [this.L, this.W];
      const lie = this.boxes.turns.flatMap((l, part) => (most[part] && y[part]! > 1e-12 ? l.filter((t) => this.goes(t)).map((t) => ({ part, axis: t.axis, u: way === 'x' ? t.w : t.h, v: way === 'x' ? t.h : t.w })) : []));
      const highs = [...new Set(lie.map((t) => t.v))];
      const left = [...most];
      const laid: Laid[] = [];
      let [at, value] = [0, 0];
      for (;;) {
        let row: { h: number; cols: { t: (typeof lie)[number]; k: number; n: number }[]; value: number } | null = null;
        for (const h of highs) {
          if (h > tall - at + EPS) continue;
          const r = this.row(lie, h, span, y, left);
          if (r.value > 0 && (!row || r.value / h > row.value / row.h + 1e-12)) row = { h, ...r };
        }
        if (!row) break;
        let x = 0;
        for (const { t, k, n } of row.cols)
          for (let c = 0; c < n; c++, x += t.u)
            for (let i = 0; i < k && left[t.part]! > 0; i++, left[t.part]!--) {
              const [px, py] = [x, at + i * t.v];
              laid.push({ part: t.part, axis: t.axis, x: way === 'x' ? px : py, y: way === 'x' ? py : px, w: (way === 'x' ? t.u : t.v) - this.kerf, h: (way === 'x' ? t.v : t.u) - this.kerf });
            }
        value += row.value;
        at += row.h;
      }
      if (!best || value > best.value + 1e-12) best = { q: most.map((n, j) => n - left[j]!), laid, value };
    }
    this.rows.set(best!.q.join(), best!);
    return best!.q;
  }
  /** 높이 h인 줄 하나에 가장 값지게 세우는 기둥들(기둥 하나에 같은 토막 k개를 쌓는다) */
  private row<T extends { part: number; u: number; v: number }>(lie: readonly T[], h: number, span: number, y: readonly number[], left: readonly number[]): { cols: { t: T; k: number; n: number }[]; value: number } {
    const list = lie
      .flatMap((t) => (t.v <= h + EPS && left[t.part]! > 0 ? [{ t, k: Math.min(left[t.part]!, Math.floor((h + EPS) / t.v)) }] : []))
      .sort((a, b) => (b.k * y[b.t.part]!) / b.t.u - (a.k * y[a.t.part]!) / a.t.u);
    const rest = [...left];
    const now: { t: T; k: number; n: number }[] = [];
    let best: { cols: typeof now; value: number } = { cols: [], value: 0 };
    let nodes = 0;
    const go = (i: number, room: number, value: number): void => {
      if (value > best.value + 1e-12) best = { cols: now.map((c) => ({ ...c })), value };
      const c = list[i];
      if (!c || nodes++ > ROW_NODES || value + (room + EPS) * ((c.k * y[c.t.part]!) / c.t.u) <= best.value + 1e-12) return;
      const { part, u } = c.t;
      for (let n = Math.min(Math.ceil(rest[part]! / c.k), Math.floor((room + EPS) / u)); n >= 0; n--) {
        const used = Math.min(rest[part]!, n * c.k);
        rest[part]! -= used;
        if (n) now.push({ ...c, n });
        go(i + 1, room - n * u, value + used * y[part]!);
        if (n) now.pop();
        rest[part]! += used;
      }
    };
    go(0, span, 0);
    return best;
  }
  /** 그 섞음의 배치: 남는 띠가 가장 넓은 것 */
  lay(q: readonly number[]): Laid[] {
    const t = this.boxes.find(q);
    const boxes = t ? this.holds(t, q) : [];
    if (boxes.length) {
      // 띠를 떼어 내는 톱날까지 뺀 넓이
      const spare = (b: Box): number => Math.max((this.W - b.w - this.kerf) * (this.L - this.kerf), (this.L - b.h - this.kerf) * (this.W - this.kerf));
      const out: Laid[] = [];
      const go = ({ w, h, of }: Box, x: number, y: number): void => {
        if ('part' in of) return void out.push({ ...of, x, y, w: w - this.kerf, h: h - this.kerf });
        go(of.a, x, y);
        go(of.b, of.way === 'x' ? x + of.a.w : x, of.way === 'y' ? y + of.a.h : y);
      };
      go(boxes.reduce((a, b) => (spare(b) > spare(a) + EPS ? b : a)), 0, 0);
      return out;
    }
    // 줄로 채운 것에서 남는 토막을 뺀다: 먼 데 놓은 것부터
    const from = [...this.rows.values()].find((r) => r.q.every((n, j) => n >= q[j]!))!;
    const over = from.q.map((n, j) => n - q[j]!);
    return [...from.laid].reverse().filter((p) => !(over[p.part]! > 0 && over[p.part]!--)).reverse();
  }
}

/** 같은 부품을 nx × ny개 붙인 네모와, 그 사이의 톱질(src/buy.ts Nest와 같은 뜻) */
export interface MixBlock {
  part: number;
  axis: number;
  x: number;
  y: number;
  nx: number;
  ny: number;
  w: number;
  h: number;
}
export interface MixCut {
  way: 'x' | 'y';
  at: number;
  from: number;
  to: number;
}
/** 놓은 토막들 → 끝에서 끝까지 지나는 톱질의 차례와 묶음. w · l은 톱질하는 네모의 크기. 그런 톱질로 나눌 수 없으면 null */
export function sawOf(laid: readonly Laid[], w: number, l: number, kerf: number): { blocks: MixBlock[]; cuts: MixCut[] } | null {
  const out: { blocks: MixBlock[]; cuts: MixCut[] } = { blocks: [], cuts: [] };
  const go = (list: readonly Laid[], x0: number, y0: number, x1: number, y1: number): boolean => {
    // 조각의 귀에서 떨어져 놓였을 수도 있다(옆 줄이 더 넓을 때)
    const [bx, by] = [list.reduce((v, p) => Math.min(v, p.x), Infinity), list.reduce((v, p) => Math.min(v, p.y), Infinity)];
    const right = list.reduce((v, p) => Math.max(v, p.x + p.w), 0);
    const top = list.reduce((v, p) => Math.max(v, p.y + p.h), 0);
    const p0 = list[0]!;
    // 같은 토막이 빈 데 없이 늘어서 있으면 한 묶음
    if (list.every((p) => p.part === p0.part && p.axis === p0.axis && Math.abs(p.w - p0.w) < EPS && Math.abs(p.h - p0.h) < EPS)) {
      const [nx, ny] = [Math.round((right - bx + kerf) / (p0.w + kerf)), Math.round((top - by + kerf) / (p0.h + kerf))];
      const grid = (v: number): boolean => Math.abs(v - Math.round(v)) < 1e-4;
      if (nx * ny === list.length && list.every((p) => grid((p.x - bx) / (p.w + kerf)) && grid((p.y - by) / (p.h + kerf)))) {
        out.blocks.push({ part: p0.part, axis: p0.axis, x: bx, y: by, nx, ny, w: p0.w, h: p0.h });
        return true;
      }
    }
    for (const way of ['x', 'y'] as const) {
      const [lo, hi] = way === 'x' ? [(p: Laid) => p.x, (p: Laid) => p.x + p.w] : [(p: Laid) => p.y, (p: Laid) => p.y + p.h];
      const sorted = [...list].sort((a, b) => lo(a) - lo(b));
      let end = -Infinity;
      for (let k = 1; k < sorted.length; k++) {
        end = Math.max(end, hi(sorted[k - 1]!));
        if (lo(sorted[k]!) < end + kerf - EPS) continue;
        out.cuts.push({ way, at: end, from: way === 'x' ? y0 : x0, to: way === 'x' ? y1 : x1 });
        const next = lo(sorted[k]!);
        return way === 'x' ? go(sorted.slice(0, k), x0, y0, end, y1) && go(sorted.slice(k), next, y0, x1, y1) : go(sorted.slice(0, k), x0, y0, x1, end) && go(sorted.slice(k), x0, next, x1, y1);
      }
    }
    return false;
  };
  return go(laid, 0, 0, w, l) ? out : null;
}
