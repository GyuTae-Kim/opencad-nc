/**
 * 661차: 3D 모형에서 황삭의 길 — 위에서부터 한 층씩, 남길 살을 더한 모형을 피해 소재를 걷는다(순수 셈. 공구가 모형에 닿는 높이는 craft-reach.ts, 지은 글의 확인은 craft-solid-check.ts, 화면은 src/app/craft-solid-ui.ts).
 *
 * **갈 수 있는 데**: 벽에 남길 살만큼 굵게, 바닥에 남길 살만큼 내려 본 공구의 끝이 그 높이까지 내려가도 모형을 파먹지 않는 자리들이다. 층이 내려갈수록 좁아지기만 한다.
 *
 * | 차례 | 하는 일 |
 * |---|---|
 * | 층 | 윗면에서 바닥까지 넣은 깊이를 넘지 않게. 공구의 밑이 얹히는 평평한 높이(단의 윗면 · 포켓의 바닥)마다 층을 하나 더 둔다: 그러지 않으면 거기에 한 층까지의 살이 남는다 |
 * | 줄 | 층마다 나란한 줄로 오가며 걷는다. 줄이 막히는 데는 자리마다 좁혀 찾고, 줄 전체를 다시 세모와 견준다 |
 * | 둥근 귀 | 코너 R의 공구는 줄과 줄 사이에 골을 남기고, 다음 층은 그 골까지 함께 먹는다. 그래서 층을 골의 높이만큼 얕게 나눠, 먹는 깊이가 넣은 것을 넘지 않게 한다 |
 * | 벽 | 줄을 다 걷은 뒤 갈 수 있는 데의 가장자리를 한 바퀴 돈다: 줄 끝의 톱니와, 줄과 줄 사이의 좁은 데를 걷는다 |
 *
 * 줄의 사이가 공구의 지름보다 좁고 가장자리를 모두 돌면, 공구가 닿을 수 있는 살은 모두 걷힌다: 닿을 수 있는 점에서 가장 가까운 공구의 자리는 그 점이 갈 수 있는 데의 안이면 줄에서 지름의 반 안이고, 밖이면 가장자리 위에 있다.
 *
 * **내려가는 데**는 넷뿐이다. 어느 것도 아니면 그 자리는 깎지 않고 까닭과 함께 준다(dead).
 * 1. 소재의 밖(공구가 소재에서 떨어진 자리)
 * 2. 이 층에서 이미 지나간 자리
 * 3. 바로 위층에서 지나간 자리에서 시작해, 줄이나 가장자리를 따라 넣은 각보다 가파르지 않게. 그 길이가 공구 지름의 반보다 짧으면 가운데로 누르게 되므로 쓰지 않는다
 * 4. 위층을 걷지 못한 데의 밑으로는 가지 않는다(두 층을 한 번에 먹는다)
 *
 * 가장자리의 길은 짧은 직선이다. 직선마다 세모와 다시 견줘, 볼록한 데를 현으로 질러 파먹으면 나눠 비킨다. 적는 자리의 반올림과 현의 어긋남을 담으려고 옆으로 0.01 mm를 더 남긴다.
 *
 * 일의 양: (마디 수 + 층 수 × 가장자리의 마디 × 14) × 자리 하나를 보는 일(craft-reach.ts). 마디는 긴 쪽이 700칸을 넘지 않는다.
 */
import { Reach, rise, tipOf, wider } from './craft-reach';

export interface SolidAsk {
  /** 작업 좌표로 놓은 세모들(꼭짓점 셋, 아홉 수씩) */
  tri: Float64Array;
  stock: { x0: number; y0: number; x1: number; y1: number };
  /** 지금의 윗면과, 공구의 끝이 갈 가장 낮은 높이 */
  top: number;
  floor: number;
  dia: number;
  /** 귀의 둥근 반지름(평 엔드밀은 0) */
  nose: number;
  down: number;
  side: number;
  leave: number;
  under: number;
  /** 비스듬히 내려가는 각의 기울기 */
  tan: number;
  /** 벽을 도는 쪽(up = 상향) */
  up: boolean;
  /** 줄의 방향 */
  along: 'x' | 'y';
  safe: number;
  gap: number;
  clear: number;
  /** 넣은 수의 단위가 몇 mm인가 */
  mm: number;
}
/** 0 급속, 1 내려가는 이송, 2 깎는 이송 */
export interface SolidStep {
  how: 0 | 1 | 2;
  x: number;
  y: number;
  z: number;
}
/** 내려갈 데가 없어 깎지 않은 데: 그 가운데와 처음 막힌 층, 길이 */
interface SolidDead {
  x: number;
  y: number;
  z: number;
  long: number;
}
export interface SolidMade {
  /** 첫 자리의 위 안전 높이에서 시작한다 */
  steps: SolidStep[];
  /** 깎은 층마다의 높이(갈 수 있는 데가 없는 밑의 층은 빼고) */
  levels: number[];
  deep: number;
  over: number;
  rows: number;
  /** 줄과 줄 사이에 남는 골의 높이(평 엔드밀은 0) */
  cusp: number;
  dead: SolidDead[];
}
/** many = 이동이 너무 많음, miss = 깎을 것이 없음(넣은 바닥까지 모두 모형), cusp = 둥근 귀가 줄 사이에 남기는 골이 한 번에 내려갈 깊이에 가까움 */
export type SolidFault = 'many' | 'miss' | 'cusp';

const LAP = 0.98;
const MANY = 400_000;
const LAYERS = 2000;
/** 긴 쪽의 칸 수 */
const CELLS = 700;
/** 쉬는 사이(ms) */
const SLICE = 60;
type P = [number, number];
interface Span {
  k: number;
  a: number;
  b: number;
  done: boolean;
}
interface Rim {
  pts: P[];
  closed: boolean;
  /** 열린 것의 처음이 소재의 밖이면 내려갈 자리 */
  from: P | null;
  done: boolean;
}

export function* makeSolid(q: SolidAsk): Generator<number, SolidMade | { fault: SolidFault }> {
  const { mm, tan, safe, gap, clear, under } = q;
  const r = q.dia / 2;
  const unit = mm > 1 ? 1e-4 : 1e-3;
  const skin = 0.01 / mm;
  const tiny = 1e-6 / mm;
  // ── 줄이 늘 가로가 되게 돌린 좌표 (u, v) ──
  const turn = q.along === 'y';
  const tri = turn ? Float64Array.from(q.tri, (_, k) => (k % 3 === 0 ? q.tri[k + 1]! : k % 3 === 1 ? -q.tri[k - 1]! : q.tri[k]!)) : q.tri;
  const s = turn ? { u0: q.stock.y0, u1: q.stock.y1, v0: -q.stock.x1, v1: -q.stock.x0 } : { u0: q.stock.x0, u1: q.stock.x1, v0: q.stock.y0, v1: q.stock.y1 };
  const back = (u: number, v: number): P => (turn ? [-v, u] : [u, v]);
  const reach = new Reach(tri, r / 4);
  /** 자리를 볼 때의 공구와, 그 자리들을 이은 직선을 볼 때의 공구 */
  const spot = wider(tipOf(q.dia, q.nose), q.leave + skin);
  const line = wider(tipOf(q.dia, q.nose), q.leave + 0.4 * skin);
  const [wide, high] = [s.u1 - s.u0, s.v1 - s.v0];
  const lap = Math.min(q.side, LAP * q.dia);
  // 평 바닥은 첫 줄이 소재를 옆 폭만큼만 물고 들어간다. 둥근 귀는 바닥의 가장자리가 들려 있어, 소재의 두 가장자리가 줄에서 반 폭 안에 들게 하고 밖의 줄을 더한다
  const span = q.nose ? high : high + 0.02 * q.dia;
  const inner = Math.ceil(span / lap - 1e-9);
  const step = span / inner;
  const before = q.nose ? Math.max(0, Math.ceil((r + step / 2) / step - 1) - 1) : 0;
  const rows = inner + before;
  const first = q.nose ? s.v0 + step / 2 - before * step : s.v0 + step - r;
  const cusp = rise(tipOf(q.dia, q.nose), step / 2);
  if (cusp > 0.8 * q.down) return { fault: 'cusp' };
  const g = Math.max(r / 12, Math.max(wide, high) / CELLS);
  if (rows * ((wide + 2 * (r + clear)) / g) > 2e7) return { fault: 'many' };
  let end = performance.now() + SLICE;
  const late = (): boolean => performance.now() > end;
  const rest = (): void => void (end = performance.now() + SLICE);

  // ── 마디마다 공구의 끝이 내려갈 수 있는 높이 ──
  const pad = r + q.leave + skin + 3 * g;
  const [nx, ny] = [Math.ceil((wide + 2 * pad) / g) + 1, Math.ceil((high + 2 * pad) / g) + 1];
  const [gx, gy] = [s.u0 - pad, s.v0 - pad];
  const low = q.floor - under;
  const node = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) node[j * nx + i] = reach.over(spot, gx + i * g, gy + j * g, low);
    if (late()) {
      yield (0.3 * j) / ny;
      rest();
    }
  }
  const [ua, ub] = [s.u0 - r - clear, s.u1 + r + clear];
  const ns = Math.max(2, Math.ceil((ub - ua) / g));
  const du = (ub - ua) / ns;
  const vAt = (k: number): number => first + step * k;
  const row = new Float64Array((ns + 1) * rows);
  for (let k = 0; k < rows; k++) {
    for (let i = 0; i <= ns; i++) row[k * (ns + 1) + i] = reach.over(spot, ua + i * du, vAt(k), low);
    if (late()) {
      yield 0.3 + (0.1 * k) / rows;
      rest();
    }
  }

  // ── 층 ──
  const levels = layersFor(node, nx, ny, { ...q, down: q.down - cusp }, unit);
  if (levels.length > LAYERS) return { fault: 'many' };
  const out = new Road(safe, gap);
  /** 그 높이에서 파먹는 자리인가 */
  const blocked = (u: number, v: number, z: number): boolean => reach.over(spot, u, v, z - under + tiny, true) > z - under + tiny;
  const clean = (a: P, b: P, z: number): boolean => !reach.dig(line, a[0], a[1], z - under + tiny, b[0], b[1], z - under + tiny, true);
  /** 갈 수 있는 점과 없는 점 사이에서 갈 수 있는 끝 */
  const edge = (fu: number, fv: number, bu: number, bv: number, z: number): P => {
    for (let n = 0; n < 40 && Math.abs(fu - bu) + Math.abs(fv - bv) > 1e-4 / mm; n++) {
      const [mu, mv] = [(fu + bu) / 2, (fv + bv) / 2];
      if (blocked(mu, mv, z)) [bu, bv] = [mu, mv];
      else [fu, fv] = [mu, mv];
    }
    return [fu, fv];
  };
  const dead: SolidDead[] = [];
  const lost = (u: number, v: number, z: number, long: number): void => {
    const [x, y] = back(u, v);
    const near = dead.find((d) => Math.hypot(d.x - x, d.y - y) < 2 * q.dia);
    if (!near) dead.push({ x, y, z, long });
    else if (near.z === z) near.long = Math.max(near.long, long);
  };
  /** 바로 위층에서 걷은 줄들. 첫 층 앞에서는 null */
  let prior: Span[][] | null = null;
  let was = q.top;
  /** 깎은 층들 */
  const used: number[] = [];
  for (const [n, z] of levels.entries()) {
    const at = z - under + tiny;
    // ── 줄 ──
    const spans: Span[][] = [];
    for (let k = 0; k < rows; k++) {
      const v = vAt(k);
      const own: Span[] = [];
      const o = k * (ns + 1);
      /** 표본 사이에 숨은 것까지: 세모가 막는 구간을 빼고 나눈다 */
      const keep = (a: number, b: number, deep = 0): void => {
        if (b - a < 1e-3 / mm || b <= s.u0 - r || a >= s.u1 + r) return;
        const hit = reach.dig(line, a, v, at, b, v, at, true);
        if (!hit) return void own.push({ k, a, b, done: false });
        if (deep > 60) return;
        const mid = a + hit.s * (b - a);
        const off = (from: number): number => {
          let [f, t] = [from, mid];
          for (let i = 0; i < 40 && Math.abs(f - t) > 1e-4 / mm; i++) {
            const m = (f + t) / 2;
            if (reach.one(spot, hit.k, m, v) > at) t = m;
            else f = m;
          }
          return f;
        };
        keep(a, off(a), deep + 1);
        keep(off(b), b, deep + 1);
      };
      for (let i = 0; i <= ns; i++) {
        if (row[o + i]! > at) continue;
        const a = i ? edge(ua + i * du, v, ua + (i - 1) * du, v, z)[0] : ua;
        while (i < ns && row[o + i + 1]! <= at) i++;
        keep(a, i < ns ? edge(ua + i * du, v, ua + (i + 1) * du, v, z)[0] : ub);
      }
      spans.push(own);
      if (late()) {
        yield 0.4 + (0.6 * (n + (0.3 * k) / rows)) / levels.length;
        rest();
      }
    }
    // ── 가장자리 ──
    const loops = yield* contours(node, nx, ny, at, (i, j, i2, j2) => edge(gx + i * g, gy + j * g, gx + i2 * g, gy + j2 * g, z), (i, j) => !blocked(gx + (i + 0.5) * g, gy + (j + 0.5) * g, z), late, rest, 0.4 + (0.6 * (n + 0.3)) / levels.length);
    const rims: Rim[] = [];
    for (const l of loops) {
      if (q.up) l.reverse();
      for (const c of trimmed(l, (p) => away(s, p) >= r - tiny)) {
        for (const pts of bent(c.pts, c.closed, z, clean, blocked, q.up ? -1 : 1, g, 0.003 / mm)) {
          const [a, b] = [pts[0]!, pts[pts.length - 1]!];
          const closed = c.closed && Math.hypot(a[0] - b[0], a[1] - b[1]) < tiny;
          const from = !closed && away(s, a) >= r - tiny ? outward(s, a, clear) : null;
          rims.push({ pts, closed, from, done: false });
        }
        if (late()) {
          yield 0.4 + (0.6 * (n + 0.6)) / levels.length;
          rest();
        }
      }
    }

    // ── 잇기 ──
    const wasAt = was;
    const ready = (x: Span): boolean => !prior || prior[x.k]!.some((p) => p.done && p.a <= x.a + skin && p.b >= x.b - skin);
    const v = (x: Span): number => vAt(x.k);
    const sweep = (x: Span): void => {
      const [a, b] = Math.abs(out.x - x.a) <= Math.abs(out.x - x.b) ? [x.a, x.b] : [x.b, x.a];
      out.to(2, a, v(x), z);
      out.to(2, b, v(x), z);
      x.done = true;
    };
    /** 이미 지나간 줄에서 옆 줄로 건널 수 있는 자리 */
    const bridge = (x: Span, y: Span, u: number): number | null => {
      const [lo, hi] = [Math.max(x.a, y.a), Math.min(x.b, y.b)];
      if (lo > hi) return null;
      const at0 = Math.min(hi, Math.max(lo, u));
      const list = [at0];
      for (let d = r / 4; d < hi - lo; d *= 2) list.push(at0 - d, at0 + d);
      list.push(lo, hi, (lo + hi) / 2);
      return list.find((c) => c >= lo && c <= hi && clean([c, v(x)], [c, v(y)], z)) ?? null;
    };
    const next = (x: Span): Span | null => {
      for (const k of [x.k + 1, x.k - 1])
        for (const y of spans[k] ?? []) {
          if (y.done || !ready(y)) continue;
          const to = Math.abs(out.x - y.a) < Math.abs(out.x - y.b) ? y.a : y.b;
          if (Math.abs(to - out.x) <= 1.5 * step && clean([out.x, out.y], [to, v(y)], z)) {
            out.to(2, to, v(y), z);
            return y;
          }
          const c = bridge(x, y, out.x);
          if (c === null) continue;
          out.to(2, c, v(x), z);
          out.to(2, c, v(y), z);
          return y;
        }
      return null;
    };
    /** 가장자리에서 그 점에 가장 가까운 자리와 그것이 든 토막(3칸보다 멀면 null) */
    const foot = (m: Rim, [u, v0]: P): { k: number; at: P } | null => {
      let best: { k: number; at: P } | null = null;
      let least = 3 * g;
      for (let k = 0; k + 1 < m.pts.length; k++) {
        const [a, b] = [m.pts[k]!, m.pts[k + 1]!];
        const [du, dv] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.max(0, Math.min(1, ((u - a[0]) * du + (v0 - a[1]) * dv) / (du * du + dv * dv)));
        const at: P = t === 1 ? b : [a[0] + t * du, a[1] + t * dv];
        const d = Math.hypot(at[0] - u, at[1] - v0);
        if (d < least) [best, least] = [{ k, at }, d];
      }
      return best;
    };
    const enter = (x: Span): boolean => {
      if (!ready(x)) return false;
      const ends = [x.a, x.b].filter((e) => e <= s.u0 - r - clear / 2 || e >= s.u1 + r + clear / 2).sort((a, b) => Math.abs(a - out.x) - Math.abs(b - out.x));
      if (ends.length) {
        out.drop(ends[0]!, v(x), z, z + gap);
        return true;
      }
      for (const k of [x.k - 1, x.k + 1])
        for (const y of spans[k] ?? []) {
          const c = y.done ? bridge(y, x, (x.a + x.b) / 2) : null;
          if (c === null) continue;
          out.drop(c, v(y), z, z + gap);
          out.to(2, c, v(x), z);
          return true;
        }
      for (const m of rims) {
        if (!m.done) continue;
        for (const e of [x.a, x.b]) {
          const f = foot(m, [e, v(x)]);
          if (!f || !clean(f.at, [e, v(x)], z)) continue;
          // 급속은 꼭 지나간 점으로만: 토막의 가운데는 적는 자리로 반올림하면 지나간 줄에서 머리카락만큼 벗어나 살에 닿는다
          out.drop(...m.pts[f.k]!, z, z + gap);
          out.to(2, ...f.at, z);
          out.to(2, e, v(x), z);
          return true;
        }
      }
      if (x.b - x.a < r) return false;
      // 비스듬히: 위층에서 지나간 자리에서 줄을 따라 오가며
      out.drop(x.a, v(x), wasAt, wasAt + gap);
      slope(out, [[x.a, v(x)], [x.b, v(x)]], false, true, wasAt, z, tan);
      return true;
    };
    const chain = (x: Span): boolean => {
      if (!enter(x)) return false;
      for (let y: Span | null = x; y; y = next(y)) sweep(y);
      return true;
    };
    /** 그 가장자리의 가까이에서 이 층을 이미 지나간 줄의 끝과, 거기서 들어가 도는 길. 열린 것은 처음이 가까울 때만 */
    const beside = (m: Rim): { from: P; way: P[] } | null => {
      let best: { from: P; way: P[] } | null = null;
      let least = Infinity;
      for (const l of spans)
        for (const x of l) {
          if (!x.done) continue;
          for (const e of [x.a, x.b]) {
            const from: P = [e, v(x)];
            const far = Math.hypot(e - out.x, v(x) - out.y);
            if (far >= least) continue;
            const f = m.closed ? foot(m, from) : Math.hypot(m.pts[0]![0] - e, m.pts[0]![1] - v(x)) < 3 * g ? { k: 0, at: m.pts[0]! } : null;
            if (f && clean(from, f.at, z)) [best, least] = [{ from, way: m.closed ? [f.at, ...m.pts.slice(f.k + 1), ...m.pts.slice(1, f.k + 1), f.at] : m.pts }, far];
          }
        }
      return best;
    };
    /** k번째 점에서 시작해 한 바퀴 */
    const around = (m: Rim, k: number): P[] => [...m.pts.slice(k), ...m.pts.slice(1, k + 1)];
    const round = (m: Rim): boolean => {
      if (m.from) {
        out.drop(...m.from, z, z + gap);
        for (const p of m.pts) out.to(2, ...p, z);
        return true;
      }
      const b = beside(m);
      if (b) {
        if (Math.hypot(out.x - b.from[0], out.y - b.from[1]) > tiny || out.z !== z) out.drop(...b.from, z, z + gap);
        for (const p of b.way) out.to(2, ...p, z);
        return true;
      }
      const [mu, mv] = [0, 1].map((a) => m.pts.reduce((w, p) => [Math.min(w[0]!, p[a]!), Math.max(w[1]!, p[a]!)], [Infinity, -Infinity])) as [P, P];
      const held = prior?.some((l) => l.some((p) => !p.done && vAt(p.k) > mv[0] - step && vAt(p.k) < mv[1] + step && p.b > mu[0] - r && p.a < mu[1] + r));
      if (held || Math.max(mu[1] - mu[0], mv[1] - mv[0]) < r) return false;
      // 위층에서 이 점을 꼭 지나가지는 않았다: 걷은 데이지만 이송으로 내려간다. 둥근 귀가 줄 사이에 남긴 골이 있을 수 있어 그 위에서부터 비스듬히
      const from = Math.min(q.top, wasAt + (cusp && cusp + skin));
      out.drop(...m.pts[0]!, from, q.top + gap);
      slope(out, m.pts, m.closed, false, from, z, tan);
      // 비스듬히 내려온 자리에서 한 바퀴 온전히. 열린 것은 처음으로 돌아갔다가 끝까지
      const k = m.pts.findIndex((p) => p[0] === out.x && p[1] === out.y);
      for (const p of m.closed ? around(m, k) : [...m.pts.slice(0, k + 1).reverse(), ...m.pts]) out.to(2, ...p, z);
      return true;
    };
    for (let more = true; more; ) {
      more = false;
      for (const l of spans) for (const x of l) if (!x.done && chain(x)) more = true;
      for (const m of rims) if (!m.done && round(m)) m.done = more = true;
      if (out.steps.length > MANY) return { fault: 'many' };
      if (late()) {
        yield 0.4 + (0.6 * (n + 0.9)) / levels.length;
        rest();
      }
    }
    for (const l of spans) for (const x of l) if (!x.done) lost((x.a + x.b) / 2, v(x), z, x.b - x.a);
    for (const m of rims) if (!m.done) lost(m.pts.reduce((w, p) => w + p[0], 0) / m.pts.length, m.pts.reduce((w, p) => w + p[1], 0) / m.pts.length, z, Math.hypot(m.pts[0]![0] - m.pts[m.pts.length >> 1]![0], m.pts[0]![1] - m.pts[m.pts.length >> 1]![1]));
    if (out.z === z) used.push(z);
    prior = spans;
    was = z;
  }
  if (!used.length) return { fault: 'miss' };
  // 처음에는 이미 안전 높이에 있다
  if (out.steps[0]!.z === safe) out.steps.shift();
  const steps = out.steps.map((p): SolidStep => ((b) => ({ how: p.how, x: b[0], y: b[1], z: p.z }))(back(p.x, p.y)));
  return { steps, levels: used, deep: used.reduce((w, z, k) => Math.max(w, (k ? used[k - 1]! : q.top) - z), 0), over: step, rows, cusp, dead };
}

/** 층의 높이들: 공구의 밑이 얹히는 평평한 높이마다 하나, 그 사이는 넣은 깊이를 넘지 않게. 적는 자리로 올려 반올림한다 */
function layersFor(node: Float64Array, nx: number, ny: number, q: SolidAsk, unit: number): number[] {
  const same = 1e-7 / q.mm;
  const flats: number[] = [];
  for (let j = 0; j < ny - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const v = node[j * nx + i]!;
      // 두 쪽의 이웃과 모두 같아야 한다: 한쪽으로만 기운 면은 그쪽으로 늘 같다
      if (v > q.floor - q.under + 2 * unit && v + q.under < q.top - unit && Math.abs(node[j * nx + i + 1]! - v) < same && Math.abs(node[(j + 1) * nx + i]! - v) < same) flats.push(v);
    }
  flats.sort((a, b) => b - a);
  const stops: number[] = [];
  const up = (v: number): number => Number((Math.ceil(v / unit - 1e-4) * unit).toFixed(6));
  let n = 0;
  for (const [k, v] of flats.entries()) {
    n = k && flats[k - 1]! - v < 10 * same ? n + 1 : 1;
    // 0.01 mm 안에서 겹치는 높이는 위의 것 하나로
    if (n === 3 && !(stops.length && stops[stops.length - 1]! - v - q.under < 0.01 / q.mm)) stops.push(up(v + q.under));
  }
  const out: number[] = [];
  let from = q.top;
  for (const z of [...stops, q.floor]) {
    const c = Math.max(1, Math.ceil((from - z) / q.down - 1e-6));
    for (let k = 1; k <= c; k++) out.push(k === c ? z : Number((Math.round((from - ((from - z) * k) / c) / unit) * unit).toFixed(6)));
    from = z;
  }
  return out;
}

/** 소재의 네모까지의 거리(안이면 0) */
const away = (s: { u0: number; u1: number; v0: number; v1: number }, [u, v]: P): number => Math.hypot(Math.max(0, s.u0 - u, u - s.u1), Math.max(0, s.v0 - v, v - s.v1));
/** 소재에서 d만큼 더 물러선 자리 */
function outward(s: { u0: number; u1: number; v0: number; v1: number }, [u, v]: P, d: number): P {
  const [du, dv] = [u < s.u0 ? u - s.u0 : u > s.u1 ? u - s.u1 : 0, v < s.v0 ? v - s.v0 : v > s.v1 ? v - s.v1 : 0];
  const l = Math.hypot(du, dv);
  return [u + (du / l) * d, v + (dv / l) * d];
}

/** 지금까지의 길(662차부터 craft-scan.ts도 쓴다) */
export class Road {
  readonly steps: SolidStep[] = [];
  x = NaN;
  y = NaN;
  z: number;
  constructor(private readonly safe: number, readonly gap: number) {
    this.z = safe;
  }
  to(how: 0 | 1 | 2, x: number, y: number, z: number): void {
    if (x === this.x && y === this.y && z === this.z) return;
    this.steps.push({ how, x, y, z });
    [this.x, this.y, this.z] = [x, y, z];
  }
  /** 안전 높이로 건너가 near까지 급속으로, 거기서 z까지 이송으로 */
  drop(x: number, y: number, z: number, near: number): void {
    if (this.z < this.safe) this.to(0, this.x, this.y, this.safe);
    this.to(0, x, y, this.safe);
    this.to(0, x, y, Math.min(this.safe, near));
    this.to(1, x, y, z);
  }
}
/** 길을 따라 z0에서 z1로 비스듬히. 닫힌 길(끝점이 첫 점)은 돌고, 열린 길은 오간다. part면 마지막 토막의 가운데에서 그치고, 아니면 그 토막의 끝까지 간다(끝난 자리가 길의 점이 되게) */
function slope(out: Road, pts: readonly P[], closed: boolean, part: boolean, z0: number, z1: number, tan: number): void {
  const want = (z0 - z1) / tan;
  const way: [P, number][] = [];
  let [k, dir, sum] = [0, 1, 0];
  while (sum < want - 1e-9) {
    if (k + dir < 0 || k + dir >= pts.length) {
      if (closed) k = 0;
      else dir = -dir;
      continue;
    }
    const [a, b] = [pts[k]!, pts[k + dir]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const f = part && len > 0 ? Math.min(1, (want - sum) / len) : 1;
    sum += len * f;
    way.push([f === 1 ? b : [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], sum]);
    k += dir;
  }
  for (const [n, [p, l]] of way.entries()) out.to(1, ...p, n === way.length - 1 ? z1 : z0 - ((z0 - z1) * l) / sum);
}

/** 소재에 닿지 않는 데(off)를 지나는 토막을 뺀다. 빈 데로 나가는 첫 점까지는 둔다 */
function trimmed(l: P[], off: (p: P) => boolean): { pts: P[]; closed: boolean }[] {
  const n = l.length;
  const away0 = l.map(off);
  const start = away0.findIndex((a, k) => a && !away0[(k + 1) % n]);
  if (start < 0) return away0[0] ? [] : [{ pts: [...l, l[0]!], closed: true }];
  const out: { pts: P[]; closed: boolean }[] = [];
  let now: P[] = [];
  for (let k = 0; k <= n; k++) {
    const i = (start + k) % n;
    now.push(l[i]!);
    if (!away0[i]) continue;
    if (now.length > 2) out.push({ pts: now, closed: false });
    now = [l[i]!];
  }
  return out;
}

/**
 * 가장자리의 점들을 이은 직선이 모형을 파먹으면 그 자리를 갈 수 있는 쪽(free = 1이면 가는 쪽의 왼쪽)으로 비켜 나누고, 곧은 데의 점은 줄인다. 비킬 수 없으면 거기서 끊는다
 */
function* bent(l: readonly P[], closed: boolean, z: number, clean: (a: P, b: P, z: number) => boolean, blocked: (u: number, v: number, z: number) => boolean, free: number, g: number, tol: number): Generator<P[]> {
  const fix = (a: P, b: P, deep: number): P[] | null => {
    if (clean(a, b, z)) return [b];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (deep > 9 || len < tol / 10) return null;
    const [nu, nv] = [(-(b[1] - a[1]) / len) * free, ((b[0] - a[0]) / len) * free];
    const [mu, mv] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let d = tol / 4;
    while (d < 2 * g && blocked(mu + nu * d, mv + nv * d, z)) d *= 2;
    if (d >= 2 * g) return null;
    let lo = d <= tol / 4 ? 0 : d / 2;
    for (let n = 0; n < 12 && d - lo > tol / 30; n++) {
      const m = (lo + d) / 2;
      if (blocked(mu + nu * m, mv + nv * m, z)) lo = m;
      else d = m;
    }
    const c: P = [mu + nu * d, mv + nv * d];
    const [p, q] = [fix(a, c, deep + 1), fix(c, b, deep + 1)];
    return p && q ? [...p, ...q] : null;
  };
  let now: P[] = [l[0]!];
  const parts: P[][] = [];
  for (let k = 1; k < l.length; k++) {
    const got = fix(l[k - 1]!, l[k]!, 0);
    if (got) for (const p of got) now.push(p);
    else {
      if (now.length > 1) parts.push(now);
      now = [l[k]!];
    }
  }
  if (now.length > 1) parts.push(now);
  // 닫힌 것이 한 데만 끊겼으면 끝과 처음은 이어져 있다
  if (closed && parts.length > 1 && parts[0]![0] === l[0] && parts[parts.length - 1]![parts[parts.length - 1]!.length - 1] === l[l.length - 1]) parts[0] = [...parts.pop()!.slice(0, -1), ...parts[0]!];
  for (const p of parts) yield thinned(p, z, clean, tol);
}
/** 곧은 데의 점을 줄인다: 건너뛴 점이 모두 tol 안이고, 이은 직선이 모형을 파먹지 않을 때만. 일의 양: 점 수 × 한 번에 건너뛰는 점 수(400까지) */
function thinned(l: readonly P[], z: number, clean: (a: P, b: P, z: number) => boolean, tol: number): P[] {
  const out: P[] = [l[0]!];
  for (let i = 0; i < l.length - 1; ) {
    const a = l[i]!;
    let j = i + 1;
    for (; j + 1 < l.length && j - i < 400; j++) {
      const b = l[j + 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let ok = len > 0;
      for (let k = i + 1; ok && k <= j; k++) {
        const [u, v] = [l[k]![0] - a[0], l[k]![1] - a[1]];
        const along = (u * (b[0] - a[0]) + v * (b[1] - a[1])) / len;
        ok = along >= 0 && along <= len && Math.abs(u * (b[1] - a[1]) - v * (b[0] - a[0])) / len <= tol;
      }
      if (!ok) break;
    }
    while (j > i + 1 && !clean(a, l[j]!, z)) j = i + Math.max(1, (j - i) >> 1);
    out.push(l[j]!);
    i = j;
  }
  return out;
}

/** 갈 수 있는 데의 가장자리를 마디의 네모마다 이어 고리로. 갈 수 있는 쪽이 왼쪽이다(막힌 벽이 오른쪽 — 하향). 일의 양: 마디 수 + 가장자리가 지나는 네모의 수 */
function* contours(node: Float64Array, nx: number, ny: number, at: number, cut: (i: number, j: number, i2: number, j2: number) => P, open: (i: number, j: number) => boolean, late: () => boolean, rest: () => void, done: number): Generator<number, P[][]> {
  const to = new Map<number, number>();
  const pts = new Map<number, P>();
  /** 네모의 변의 이름: 아래 · 위는 가로 변, 왼쪽 · 오른쪽은 세로 변 */
  const name = (i: number, j: number, side: 'b' | 'r' | 't' | 'l'): number => (side === 'b' ? 2 * (j * nx + i) : side === 't' ? 2 * ((j + 1) * nx + i) : side === 'l' ? 2 * (j * nx + i) + 1 : 2 * (j * nx + i + 1) + 1);
  const point = (e: number): void => {
    if (pts.has(e)) return;
    const k = e >> 1;
    const [i, j] = [k % nx, Math.floor(k / nx)];
    const [i2, j2] = e % 2 ? [i, j + 1] : [i + 1, j];
    pts.set(e, node[k]! <= at ? cut(i, j, i2, j2) : cut(i2, j2, i, j));
  };
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const k = j * nx + i;
      const code = (node[k]! <= at ? 1 : 0) + (node[k + 1]! <= at ? 2 : 0) + (node[k + nx + 1]! <= at ? 4 : 0) + (node[k + nx]! <= at ? 8 : 0);
      if (!code || code === 15) continue;
      const legs = code === 5 ? (open(i, j) ? ['br', 'tl'] : ['bl', 'tr']) : code === 10 ? (open(i, j) ? ['lb', 'rt'] : ['rb', 'lt']) : [LEGS[code]!];
      for (const l of legs) {
        const [a, b] = [name(i, j, l[0] as 'b'), name(i, j, l[1] as 'b')];
        point(a);
        point(b);
        to.set(a, b);
      }
    }
    if (late()) {
      yield done;
      rest();
    }
  }
  const out: P[][] = [];
  for (const first of to.keys()) {
    if (!to.has(first)) continue;
    const l: P[] = [];
    for (let e: number | undefined = first; e !== undefined && to.has(e); ) {
      const p = pts.get(e)!;
      const last = l[l.length - 1];
      if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-9) l.push(p);
      const go: number = to.get(e)!;
      to.delete(e);
      e = go;
    }
    if (l.length > 2) out.push(l);
  }
  return out;
}
/** 네 귀(왼쪽 아래 1 · 오른쪽 아래 2 · 오른쪽 위 4 · 왼쪽 위 8) 가운데 갈 수 있는 것의 합마다, 갈 수 있는 쪽을 왼쪽에 두고 들어오는 변과 나가는 변 */
const LEGS: Readonly<Record<number, string>> = { 1: 'bl', 2: 'rb', 4: 'tr', 8: 'lt', 3: 'rl', 6: 'tb', 12: 'lr', 9: 'bt', 14: 'lb', 13: 'br', 11: 'rt', 7: 'tl' };
