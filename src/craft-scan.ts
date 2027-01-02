/**
 * 662차: 3D 모형을 둥근 귀의 공구(볼 · 코너 R)로 다듬는 길 — 나란한 줄을 따라 공구가 모형에 닿는 높이를 이어 달린다(순수 셈. 닿는 높이는 craft-reach.ts, 지은 글의 확인과 남은 골은 craft-scan-check.ts, 화면은 src/app/craft-scan-ui.ts).
 *
 * **높이**: 남길 살 L은 면에 수직으로 잰 것이다. 공구를 모든 쪽으로 L만큼 부풀려(둥근 귀의 반지름과 온 반지름에 L을 더하고 평평한 데는 그대로) 닿는 높이 T를 찾으면, 진짜 공구의 끝은 T + L에 있다: 둥근 귀의 가운데가 같은 자리이기 때문이다.
 * 높이로만 L을 올리면 기운 벽에서는 살이 L × cos(기운 각)으로 얇아진다.
 *
 * **점과 점 사이**: 넣은 벗어남 e 가운데 0.4e만큼 더 부풀려 점을 잡고, 이은 직선은 적는 자리의 반올림만큼만 부풀린 공구로 세모와 다시 견준다(craft-reach.ts dig). 걸리면 그 자리에 점을 더 둔다.
 * 점은 두 점 사이의 셋(가운데와 사분의 일)이 이은 직선에서 모두 벗어남 안에 들 때까지 반씩 나눠 더한다.
 * 그래서 능선을 질러 깎지 않고, 길은 모형에서 L과 L + e 사이에 있다. 곧은 벽에서는 높이가 한 자리에서 뛴다: 두 점의 사이를 0.0002 mm까지 반으로 나눠 곧게 오르내린다.
 *
 * | 깎지 않는 데 | 까닭 |
 * |---|---|
 * | 공구가 모형에서 먼 데 | 바닥 Z의 높이에서 줄의 사이보다 가까이에 모형이 없으면 줄을 끊는다: 이미 걷은 바닥을 볼의 끝으로 문지르기만 한다. 줄의 사이 안에 있으면 닿지 않아도 지난다: 그 줄이 없으면 벽과 비탈의 밑에 줄의 사이보다 두꺼운 살이 남는다 |
 * | 살이 너무 두꺼운 데 | 앞의 가공이 남긴 살이 넣은 두께(most)보다 두껍게 남아 있고(모형까지의 가장 가까운 거리), 공구가 거기를 그보다 깊이 먹는 데. 황삭이 들어가지 못한 좁은 골이 그렇다. 벽에 곧게 선 얇은 살은 높이가 커도 얇으므로 깎는다 |
 *
 * **줄**: 모형을 담는 네모를 공구가 닿는 만큼 키운 데를 고르게 나눈다. 끝의 두 줄은 네모의 옆면에 꼭 닿는다.
 * **옮기기**: 오가며면 다음 줄로 면을 따라 옮기거나(넣은 대로) 들어 올린다. 면을 따라가는 길도 줄과 똑같이 짓는다. 급속은 안전 높이에서만 옆으로 가고, 내려갈 때는 거기 남은 소재의 꼭대기에서 gap 위까지만 급속이다.
 *
 * 일의 양: 줄의 길이 ÷ (공구 반지름 ÷ 6) × 자리 하나를 보는 일 + 이동 수 × 직선 하나를 보는 일.
 */
import { NONE, PIN, Reach, grown, rise, scallopOf, tipOf, unitOf, type Tip } from './craft-reach';
import { Road, type SolidStep } from './craft-solid';
import type { GridSpec } from './sim/grid';

export interface ScanAsk {
  /** 작업 좌표로 놓은 세모들과 그 상자 */
  tri: Float64Array;
  min: readonly number[];
  max: readonly number[];
  /** 지금의 윗면과, 공구의 끝이 갈 가장 낮은 높이 */
  top: number;
  floor: number;
  dia: number;
  /** 둥근 귀의 반지름(볼이면 지름의 반) */
  nose: number;
  /** 면에 수직으로 남길 살 */
  leave: number;
  /** 줄의 사이 */
  step: number;
  /** 길이 모형에서 떨어지는 쪽으로 벗어나도 되는 거리 */
  tol: number;
  /** 이보다 두껍게 남은 살은 깎지 않는다 */
  most: number;
  along: 'x' | 'y';
  /** zig = 오가며, climb = 하향만, up = 상향만 */
  way: 'zig' | 'climb' | 'up';
  /** 다음 줄로 면을 따라 옮기나(아니면 들어 올린다) */
  link: boolean;
  /** 공구의 가운데가 다닐 네모. null이면 온 모형 */
  box: readonly [x0: number, y0: number, x1: number, y1: number] | null;
  /** 이 기울기보다 가파르게 내려가면 내려가는 이송으로 */
  tan: number;
  safe: number;
  gap: number;
  mm: number;
  /** 앞의 가공들이 깎은 소재의 높이와, 거기에 높이로 더 남아 있을 수 있는 만큼(황삭의 한 층). 모르면 null */
  left: { spec: GridSpec; h: Float32Array; more: number } | null;
}
export interface ScanMade {
  /** 첫 자리의 위 안전 높이에서 시작한다 */
  steps: SolidStep[];
  low: number;
  /** 줄들의 자리(줄에 직교하는 쪽), 실제의 사이, 평평한 데에 남는 골의 높이 */
  rows: number[];
  step: number;
  flat: number;
  lifts: number;
  /** 살이 두꺼워 비운 토막들: 줄의 번호와 두 끝(줄을 따라)을 이어 적음 */
  skips: number[];
}
/** many 이동이 너무 많음, miss 네모 안에 모형이 없음, heavy 모두 살이 두꺼워 깎을 데가 없음 */
export type ScanFault = 'many' | 'miss' | 'heavy';

const MANY = 600_000;
const SLICE = 60;
/** 위에서 본 길의 한 점: 처음에서 간 거리와 공구 끝의 높이 */
interface Dot {
  s: number;
  z: number;
}
/** 줄의 한 토막: 줄의 번호와 두 끝(줄을 따라), 점들 */
interface Run {
  k: number;
  a: number;
  b: number;
  dots: Dot[];
  done: boolean;
}

export function* makeScan(q: ScanAsk): Generator<number, ScanMade | { fault: ScanFault }> {
  const { mm, leave, tol, floor } = q;
  const tip = tipOf(q.dia, q.nose);
  const unit = unitOf(mm);
  const tiny = 1e-7 / mm;
  const near0 = 2e-4 / mm;
  // ── 줄이 늘 가로가 되게 돌린 좌표 (u, v) ──
  const turn = q.along === 'y';
  const tri = turn ? Float64Array.from(q.tri, (_, k) => (k % 3 === 0 ? q.tri[k + 1]! : k % 3 === 1 ? -q.tri[k - 1]! : q.tri[k]!)) : q.tri;
  const back = (u: number, v: number): [number, number] => (turn ? [-v, u] : [u, v]);
  const reach = new Reach(tri, tip.r / 4);
  /** 점을 잡는 공구와, 이은 직선을 견줄 공구. 모형의 곁인지는 조금 더 부풀려 본다 */
  const [up, upV, upW] = [leave + 0.4 * tol, leave + 0.9 * unit, leave + tol];
  const [spot, line, wide] = [grown(tip, up), grown(tip, upV), grown(tip, upW)];
  const at = (u: number, v: number): number => reach.over(spot, u, v, floor - up) + up;
  const clean = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean => !reach.dig(line, ax, ay, az - upV, bx, by, bz - upV, true);

  // ── 줄 ──
  // 옆면에 꼭 닿게 서면 닿는지가 셈의 끝자리에서 갈린다: 점을 잡는 공구가 닿지 않을 만큼만 비켜 선다
  const r = tip.r + up + 0.1 * tol;
  const [lo, hi] = q.box ? [[q.box[0], q.box[1]], [q.box[2], q.box[3]]] : [[q.min[0]! - r, q.min[1]! - r], [q.max[0]! + r, q.max[1]! + r]];
  const [u0, u1, v0, v1] = turn ? [lo[1]!, hi[1]!, -hi[0]!, -lo[0]!] : [lo[0]!, hi[0]!, lo[1]!, hi[1]!];
  const n = Math.max(1, Math.ceil((v1 - v0) / q.step - 1e-9));
  const step = (v1 - v0) / n;
  const rows = Array.from({ length: n + 1 }, (_, k) => (k === n ? v1 : v0 + step * k));
  /** 바닥 Z에 선 공구에서 줄의 사이 안에 모형이 있나 */
  const beside: Tip = { ...wide, flat: wide.flat + step, r: wide.r + step };
  const touches = (u: number, v: number): boolean => reach.over(beside, u, v, floor - upW + tiny, true) > floor - upW + tiny;
  const fine = tip.r / 6;
  const ns = Math.max(1, Math.ceil((u1 - u0) / fine));
  if (rows.length * ns > 3e7) return { fault: 'many' };
  let end = performance.now() + SLICE;
  const late = (): boolean => performance.now() > end;
  const rest = (): void => void (end = performance.now() + SLICE);

  // ── 살이 두꺼운 마디 ──
  const heavy = q.left ? yield* thickNodes(q, reach, turn, late, rest) : null;
  /** 그 자리에 공구를 대면 두꺼운 살을 most보다 깊이 먹는가 */
  const blocked = (u: number, v: number, z: number): boolean => {
    const [x, y] = back(u, v);
    if (!heavy?.near(x, y)) return false;
    // 표본과 표본 사이에서 더 낮게 내려가는 것까지
    const d = fine / 2;
    return heavy.hit(x, y, Math.min(z, at(u - d, v), at(u + d, v), at(u, v - d), at(u, v + d)));
  };
  /** 이은 길의 점들 가운데 두꺼운 살을 먹는 것: 골의 밑처럼 표본과 표본 사이에서만 깊이 내려가는 데 */
  const eats = (ax: number, ay: number, ex: number, ey: number, dots: readonly Dot[]): Dot[] =>
    heavy
      ? dots.filter((p) => {
          const [x, y] = back(ax + ex * p.s, ay + ey * p.s);
          return heavy.near(x, y) && heavy.hit(x, y, p.z);
        })
      : [];

  // ── 줄마다 깎을 토막 ──
  const runs: Run[] = [];
  const skips: number[] = [];
  let seen = false;
  const du = (u1 - u0) / ns;
  for (const [k, v] of rows.entries()) {
    const zs = Float64Array.from({ length: ns + 1 }, (_, i) => at(u0 + i * du, v));
    const uAt = (i: number): number => (i === ns ? u1 : u0 + i * du);
    const meets = (u: number, z: number): boolean => z > floor + tiny || touches(u, v);
    let held = false;
    const free = Array.from(zs, (z, i) => {
      const on = meets(uAt(i), z);
      seen ||= on;
      const stop = on && blocked(uAt(i), v, z);
      // 비운 토막은 곁의 표본까지로 적는다
      if (stop && !held) skips.push(k, uAt(Math.max(0, i - 1)), 0);
      if (stop) skips[skips.length - 1] = uAt(Math.min(ns, i + 1));
      held = stop;
      return on && !stop;
    });
    /** 깎는 데(good)와 아닌 데 사이의, 깎는 쪽의 끝 */
    const edge = (good: number, bad: number): number => {
      for (let i = 0; i < 40 && Math.abs(good - bad) > 1e-4 / mm; i++) {
        const m = (good + bad) / 2;
        const z = at(m, v);
        if (meets(m, z) && !blocked(m, v, z)) good = m;
        else bad = m;
      }
      return good;
    };
    for (let i = 0; i <= ns; i++) {
      if (!free[i]) continue;
      const from = i;
      while (i < ns && free[i + 1]) i++;
      const [a, b] = [from ? edge(uAt(from), uAt(from - 1)) : u0, i < ns ? edge(uAt(i), uAt(i + 1)) : u1];
      // 길을 이어 보니 두꺼운 살을 먹는 데가 있으면 그 둘레를 비우고 양쪽을 다시 잇는다
      for (const todo: [number, number][] = [[a, b]]; todo.length; ) {
        const [c, d] = todo.pop()!;
        if (d - c < tol) continue;
        const mids: Dot[] = [];
        for (let j = from; j <= i; j++) if (uAt(j) > c + near0 && uAt(j) < d - near0) mids.push({ s: uAt(j) - c, z: zs[j]! });
        const dots = trace(c, v, d, v, mids);
        const bad = dots ? eats(c, v, 1, 0, dots) : [];
        if (dots && !bad.length) runs.push({ k, a: c, b: d, dots, done: false });
        else if (!dots) skips.push(k, c, d);
        else {
          const holes: [number, number][] = [];
          for (const p of bad) {
            const [l, h] = [Math.max(c, c + p.s - fine / 2), Math.min(d, c + p.s + fine / 2)];
            if (holes.length && l <= holes[holes.length - 1]![1]) holes[holes.length - 1]![1] = h;
            else holes.push([l, h]);
          }
          let w = c;
          const parts: [number, number][] = [];
          for (const [l, h] of holes) {
            skips.push(k, l, h);
            parts.push([w, l]);
            w = h;
          }
          // 왼쪽 것부터 잇도록 뒤집어 쌓는다
          todo.push([w, d]);
          for (const x of parts.reverse()) todo.push(x);
        }
      }
    }
    if (late()) {
      yield 0.15 + (0.8 * k) / rows.length;
      rest();
    }
  }
  if (!runs.length) return { fault: seen ? 'heavy' : 'miss' };

  /**
   * 위에서 본 곧은 선을 따라 공구가 모형에 닿는 높이를 이은 점들. known = 이미 본 점들. 모형을 파먹지 않는 길을 내지 못하면 null
   * ① 높이의 가운데가 이은 직선에서 벗어나면 나눈다 ② 벗어남 안에서 점을 줄인다 ③ 직선마다 세모와 견줘 걸리면 점을 되살리거나 더한다
   */
  function trace(ax: number, ay: number, bx: number, by: number, known: readonly Dot[]): Dot[] | null {
    const len = Math.hypot(bx - ax, by - ay);
    const [ex, ey] = len > 0 ? [(bx - ax) / len, (by - ay) / len] : [0, 0];
    const high = (s: number): number => at(ax + ex * s, ay + ey * s);
    const all: Dot[] = [{ s: 0, z: high(0) }];
    const half = (p: Dot, w: Dot): Dot => ((v) => ({ s: v, z: high(v) }))((p.s + w.s) / 2);
    /** m = 두 점의 가운데. 가운데와 사분의 일에서 모두 이은 직선에 가까워야 그친다: 가운데에서만 보면 S자로 굽은 데를 놓친다(볼과 반지름이 거의 같은 골에서 벽으로 오르는 데) */
    const fill = (p: Dot, m: Dot, w: Dot, deep: number): void => {
      if (w.s - p.s > near0 && deep < 30) {
        const [a, b] = [half(p, m), half(m, w)];
        if (deep < 1 || [a, m, b].some((v) => away(p, w, v) > 0.15 * tol)) {
          fill(p, a, m, deep + 1);
          fill(m, b, w, deep + 1);
          return;
        }
        all.push(a, m, b);
      }
      all.push(w);
    };
    const ends = [...known, { s: len, z: high(len) }];
    for (const w of ends) ((p) => fill(p, half(p, w), w, 0))(all[all.length - 1]!);
    const safe = (p: Dot, w: Dot): boolean => clean(ax + ex * p.s, ay + ey * p.s, p.z, ax + ex * w.s, ay + ey * w.s, w.z);
    const out: Dot[] = [all[0]!];
    /** i와 j 사이의 점들을 살려 가며 잇는다 */
    const join = (p: Dot, w: Dot, i: number, j: number, deep: number): boolean => {
      if (safe(p, w)) {
        out.push(w);
        return true;
      }
      if (j - i > 1) {
        const m = (i + j) >> 1;
        return join(p, all[m]!, i, m, deep + 1) && join(all[m]!, w, m, j, deep + 1);
      }
      if (w.s - p.s > near0 && deep < 60) {
        const s = (p.s + w.s) / 2;
        const m = { s, z: high(s) };
        return join(p, m, i, j, deep + 1) && join(m, w, i, j, deep + 1);
      }
      // 높이가 한 자리에서 뛴다: 높은 쪽의 높이로 건너간다(어느 자리에서나 더 높은 데는 비어 있다)
      const z = Math.max(p.z, w.z);
      const [a, b] = [{ s: p.s, z }, { s: w.s, z }];
      if (!safe(p, a) || !safe(a, b) || !safe(b, w)) return false;
      out.push(a, b, w);
      return true;
    };
    for (let i = 0; i < all.length - 1; ) {
      let j = i + 1;
      while (j + 1 < all.length && j - i < 300 && within(all, i, j + 1, 0.4 * tol, 0.35 * tol)) j++;
      if (!join(all[i]!, all[j]!, i, j, 0)) return null;
      i = j;
    }
    return out;
  }

  // ── 잇기 ──
  const road = new Road(q.safe, q.gap);
  let lifts = 0;
  const go = (run: readonly Dot[], ax: number, ay: number, bx: number, by: number, flip: boolean): void => {
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const list = flip ? [...run].reverse() : run;
    for (const p of list) {
      const [x, y] = [ax + ((bx - ax) * p.s) / len, ay + ((by - ay) * p.s) / len];
      const far = Math.hypot(x - road.x, y - road.y);
      road.to(road.z - p.z > q.tan * far + tiny ? 1 : 2, x, y, p.z);
    }
  };
  /** 그 자리로 내려갈 때 급속을 그칠 높이: 공구의 밑과 둘레에 남은 소재의 꼭대기에서 */
  const nearAt = (u: number, v: number, z: number): number => {
    const { left } = q;
    if (!left) return q.top + q.gap;
    return Math.min(q.top, Math.max(z + left.more, crest(left, ...back(u, v), tip.r))) + q.gap;
  };
  const sweep = (x: Run, flip: boolean): void => {
    go(x.dots, x.a, rows[x.k]!, x.b, rows[x.k]!, flip);
    x.done = true;
  };
  const drop = (x: Run, flip: boolean): void => {
    const [u, p] = flip ? [x.b, x.dots[x.dots.length - 1]!] : [x.a, x.dots[0]!];
    const v = rows[x.k]!;
    lifts++;
    road.drop(u, v, p.z, nearAt(u, v, p.z));
  };
  /** 면을 따라 다음 줄로: 가까운 끝이 공구의 지름 안에 있을 때만 */
  const next = (x: Run): { run: Run; flip: boolean } | null => {
    if (!q.link || q.way !== 'zig') return null;
    const own = (starts.get(x.k + 1) ?? []).filter((y) => !y.done).map((y) => ({ run: y, flip: Math.abs(y.b - road.x) < Math.abs(y.a - road.x) })).sort((a, b) => Math.abs((a.flip ? a.run.b : a.run.a) - road.x) - Math.abs((b.flip ? b.run.b : b.run.a) - road.x))[0];
    if (!own) return null;
    const [u, v] = [own.flip ? own.run.b : own.run.a, rows[x.k + 1]!];
    const far = Math.hypot(u - road.x, v - road.y);
    if (far > Math.max(3 * step, q.dia)) return null;
    const m = Math.ceil(far / fine);
    for (let i = 1; i < m; i++) {
      const [a, b] = [road.x + ((u - road.x) * i) / m, road.y + ((v - road.y) * i) / m];
      if (heavy && blocked(a, b, at(a, b))) return null;
    }
    const [ax, ay] = [road.x, road.y];
    const dots = trace(ax, ay, u, v, []);
    if (!dots || (far > 0 && eats(ax, ay, (u - ax) / far, (v - ay) / far, dots).length)) return null;
    go(dots, ax, ay, u, v, false);
    return own;
  };
  const starts = new Map<number, Run[]>();
  for (const x of runs) starts.set(x.k, [...(starts.get(x.k) ?? []), x]);
  // 하향은 아직 깎지 않은 살이 가는 쪽의 오른쪽에 있다: 줄이 왼쪽으로 늘어나므로 −u로 간다
  const back1 = q.way === 'climb';
  for (const first of runs) {
    if (first.done) continue;
    let own: { run: Run; flip: boolean } | null = { run: first, flip: q.way === 'zig' ? !Number.isNaN(road.x) && Math.abs(first.b - road.x) < Math.abs(first.a - road.x) : back1 };
    drop(own.run, own.flip);
    while (own) {
      sweep(own.run, own.flip);
      if (road.steps.length > MANY) return { fault: 'many' };
      own = next(own.run);
    }
    if (late()) {
      yield 0.97;
      rest();
    }
  }
  if (road.steps[0]!.z === q.safe) road.steps.shift();
  const steps = road.steps.map((p): SolidStep => ((b) => ({ how: p.how, x: b[0], y: b[1], z: p.z }))(back(p.x, p.y)));
  return { steps, low: steps.reduce((z, p) => Math.min(z, p.z), Infinity), rows, step, flat: scallopOf(tip, step), lifts, skips };
}

/** 점 m이 p와 w를 이은 직선에서 떨어진 거리 */
function away(p: Dot, w: Dot, m: Dot): number {
  const [a, b] = [w.s - p.s, w.z - p.z];
  const ll = a * a + b * b;
  const t = ll > 0 ? Math.max(0, Math.min(1, ((m.s - p.s) * a + (m.z - p.z) * b) / ll)) : 0;
  return Math.hypot(m.s - p.s - t * a, m.z - p.z - t * b);
}
/** i와 j를 이은 직선에서 그 사이의 점들이, 직선의 아래로(살이 더 남는 쪽) low 안이고 위로(모형을 파먹는 쪽) high 안인가 */
function within(l: readonly Dot[], i: number, j: number, low: number, high: number): boolean {
  const [p, w] = [l[i]!, l[j]!];
  const [a, b] = [w.s - p.s, w.z - p.z];
  const len = Math.hypot(a, b);
  if (!(len > 0)) return false;
  for (let k = i + 1; k < j; k++) {
    const [x, y] = [l[k]!.s - p.s, l[k]!.z - p.z];
    const on = (x * a + y * b) / len;
    const off = (y * a - x * b) / len;
    if (on < 0 || on > len || off > high || off < -low) return false;
  }
  return true;
}

/** 그 자리에 선 공구의 밑과 둘레의 칸까지에서 가장 높은 소재 */
function crest({ spec: s, h }: { spec: GridSpec; h: Float32Array }, x: number, y: number, r: number): number {
  const far = r + 2 * Math.max(s.dx, s.dy);
  let top = -Infinity;
  for (let j = Math.max(0, Math.ceil((y - far - s.y0) / s.dy)); j <= Math.min(s.ny - 1, Math.floor((y + far - s.y0) / s.dy)); j++) {
    const w = Math.sqrt(Math.max(0, far * far - (s.y0 + j * s.dy - y) ** 2));
    for (let i = Math.max(0, Math.ceil((x - w - s.x0) / s.dx)); i <= Math.min(s.nx - 1, Math.floor((x + w - s.x0) / s.dx)); i++) top = Math.max(top, h[j * s.nx + i]!);
  }
  return top;
}

/** 모형까지의 가장 가까운 거리가 most보다 먼 살의 마디들 */
interface Heavy {
  /** 그 자리에 선 공구의 둘레에 두꺼운 살이 하나라도 있나 */
  near(x: number, y: number): boolean;
  /** 그 자리에 선 공구가 두꺼운 살을 most보다 깊이 먹나. 마디와 표본의 사이에 숨은 것까지 걸리게 공구의 둘레를 그만큼 넉넉히 본다 */
  hit(x: number, y: number, z: number): boolean;
}
/** 일의 양: 마디 수 × 그 마디의 모형의 높이를 보는 일 + 높이로 most보다 두꺼운 마디 수 × 가장 가까운 세모를 찾는 일(most 안에서만) */
function* thickNodes(q: ScanAsk, reach: Reach, turn: boolean, late: () => boolean, rest: () => void): Generator<number, Heavy | null> {
  const { spec: s, h } = q.left!;
  const thick = new Uint8Array(s.nx * s.ny);
  /** 왼쪽 아래까지의 네모에 든 두꺼운 마디의 수: 곁에 하나도 없는 자리를 바로 가린다 */
  const sum = new Uint32Array((s.nx + 1) * (s.ny + 1));
  const r = q.dia / 2;
  const cell = Math.max(s.dx, s.dy);
  const most = q.most * (1 + 1e-9);
  const [lo, hi] = q.box ? [[q.box[0] - r, q.box[1] - r], [q.box[2] + r, q.box[3] + r]] : [[q.min[0]! - 2 * r, q.min[1]! - 2 * r], [q.max[0]! + 2 * r, q.max[1]! + 2 * r]];
  for (let j = 0; j < s.ny; j++) {
    const y = s.y0 + j * s.dy;
    let row = 0;
    for (let i = 0; i < s.nx; i++) {
      const k = j * s.nx + i;
      const x = s.x0 + i * s.dx;
      const z = h[k]!;
      if (z - q.floor > q.most - cell && x >= lo[0]! && x <= hi[0]! && y >= lo[1]! && y <= hi[1]!) {
        const [u, v] = turn ? [y, -x] : [x, y];
        if (z - reach.over(PIN, u, v, NONE) > q.most - cell) {
          const t = reach.far(u, v, z, most);
          let on = t >= q.most;
          // 층의 계단의 귀는 마디와 마디 사이에 있다: 모형에서 멀어지는 쪽으로 한 칸 더 간 데까지 본다
          const f = !on && t > q.most - cell ? reach.foot(u, v, z, q.most) : null;
          const flat = f ? Math.hypot(u - f.x, v - f.y) : 0;
          if (f && flat > 1e-3 * f.d) on = reach.far(u + ((u - f.x) / flat) * cell, v + ((v - f.y) / flat) * cell, z, most) >= q.most;
          if (on) thick[k] = 1;
        }
      }
      row += thick[k]!;
      sum[(j + 1) * (s.nx + 1) + i + 1] = sum[j * (s.nx + 1) + i + 1]! + row;
    }
    if (late()) {
      yield (0.15 * j) / s.ny;
      rest();
    }
  }
  if (!sum[sum.length - 1]) return null;
  const tip = tipOf(q.dia, q.nose);
  const pad = Math.max(cell, r / 12);
  const far = r + pad;
  const span = (x: number, y: number): [number, number, number, number] => [Math.max(0, Math.ceil((x - far - s.x0) / s.dx)), Math.min(s.nx - 1, Math.floor((x + far - s.x0) / s.dx)), Math.max(0, Math.ceil((y - far - s.y0) / s.dy)), Math.min(s.ny - 1, Math.floor((y + far - s.y0) / s.dy))];
  return {
    near(x, y) {
      const [i0, i1, j0, j1] = span(x, y);
      const at = (i: number, j: number): number => sum[j * (s.nx + 1) + i]!;
      return i1 >= i0 && j1 >= j0 && at(i1 + 1, j1 + 1) - at(i0, j1 + 1) - at(i1 + 1, j0) + at(i0, j0) > 0;
    },
    hit(x, y, z) {
      const [i0, i1, j0, j1] = span(x, y);
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const k = j * s.nx + i;
          if (!thick[k]) continue;
          const d = Math.hypot(s.x0 + i * s.dx - x, s.y0 + j * s.dy - y);
          if (d < far && h[k]! - z - rise(tip, Math.max(0, d - pad)) > q.most) return true;
        }
      return false;
    },
  };
}
