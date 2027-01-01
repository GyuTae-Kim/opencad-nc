/**
 * 650차: 도면에서 고른 선들을 선반의 반쪽 단면으로 읽는다(순수 셈). 도면 읽기는 dxf.ts, 선 잇기는 outline.ts, 읽은 모양을 깎는 길은 craft-form.ts · craft-turn.ts다.
 *
 * 사람이 고르는 것: 바깥의 선들과 안(구멍)의 선들, 축이 놓인 쪽과 자리, 척이 있는 쪽, 반쪽만 그렸는지 온 단면인지, 세로 치수가 반지름인지 지름인지. 앱은 짐작하지 않고, 읽은 가장 굵은 지름과 길이를 보인다.
 *
 * - 바깥은 고른 선들 가운데 Z마다 축에서 가장 먼 것, 안은 가장 가까운 것이다. 그래서 선의 차례 · 방향 · 나눠 그린 것 · 겹쳐 그린 것에 상관없고, 닫힌 반쪽 단면 하나를 바깥과 안에 함께 고를 수 있다.
 * - 구멍의 계단마다 저쪽의 모서리가 축을 가로지르는 선으로 보이게 그린 도면이 많다. 그 뒤로 구멍이 이어지면 바닥이 아니다(throughEdges).
 * - 온 단면이면 두 쪽을 겹쳐 보고, 다르면 읽지 않고 어디가 얼마나 다른지 말한다.
 * - 앞(척의 반대쪽)으로 가장 나온 점이 다 깎은 앞면이다.
 * - 651차: 들어갔다 나오는 데까지 그려진 겉 그대로(bare)도 함께 준다. 날의 각을 넣은 가공이 거기까지 깎는다.
 * - 세로를 지름으로 그린 도면의 원호는 원호가 아니라 눌린 타원이 되므로 읽지 않는다.
 *
 * 일의 양: 토막 수 × 같은 Z에 걸린 토막 수.
 */
import { climb, formAt, type Climbed, type TurnForm } from './craft-form';
import { boxOf } from './outline';
import { arcEdge, lineEdge, type Edge } from './rest-curve';

export interface SectionAsk {
  /** 고른 선들(프로그램의 단위, 도면의 좌표) */
  out: readonly (readonly Edge[])[];
  in: readonly (readonly Edge[])[];
  /** 축이 도면의 X와 나란한가 Y와 나란한가 */
  axis: 'x' | 'y';
  /** 척이 그 좌표의 작은 쪽에 있나 큰 쪽에 있나 */
  chuck: 'low' | 'high';
  /** 온 단면(축의 양쪽을 모두 그림) */
  whole: boolean;
  /** 축의 자리: 고른 선들의 가장 작은 · 큰 좌표 · 가운데이거나, 적은 수 */
  at: 'low' | 'high' | 'mid' | number;
  /** 세로 치수를 지름으로 그렸다 */
  dia: boolean;
  /** 다 깎은 앞면의 Z */
  face: number;
  /** 바깥과 안을 깎을 끝의 Z. 모양의 끝보다 앞이면 거기서 그치고, 척 쪽이면 끝의 지름 그대로 더 간다(절단할 자리나 뚫린 구멍). 없으면 모양의 끝까지 */
  stop: Record<'out' | 'in', number | null>;
  /** 652차: 거짓이면 안의 선들은 크기를 잴 때만 본다(구멍을 다른 물림에서 낸다) */
  hole?: boolean;
  /** 653차: 참이면 막힌 구멍의 바닥 너머에 떨어져 있는 안의 선들을 봐준다(반대쪽에서 내는 구멍이다. 부르는 쪽이 그쪽에서도 읽는다) */
  far?: boolean;
  /** 이만큼까지는 같은 자리로 본다(선을 이을 때의 거리) */
  tol: number;
  mm: number;
}
/** none = 고른 선이 없음, both = 축의 양쪽에 선이 있음, half = 온 단면인데 한쪽뿐임, uneven = 두 쪽이 다름, gap = 선이 끊김, arc = 지름으로 그린 원호, flat = 길이가 없음, mouth = 구멍의 선이 앞면에서 시작하지 않음, solid = 안으로 고른 선에 앞면의 구멍이 없음, past = 끝의 Z가 앞면보다 앞임 */
export type SectionFault = 'none' | 'both' | 'half' | 'uneven' | 'gap' | 'arc' | 'flat' | 'mouth' | 'solid' | 'past';
export type Section =
  | { ok: true; form: Partial<Record<'out' | 'in', TurnForm>>; /** 읽은 것을 보일 때: 축의 자리(도면의 좌표), 고른 모든 선의 가장 굵은 지름, 길이, 앞면의 지름들 */ axis: number; most: number; length: number; bore: number | null; /** 고른 선들을 (Z, 축에서의 거리)로 옮긴 것. 온 단면이면 두 쪽 */ lines: Edge[] }
  | { ok: false; side: 'out' | 'in'; fault: SectionFault; at: number[] };

/** 토막을 (z, 축에서의 거리)로: 부호만 바꾸고 축을 맞바꾸므로 원호는 원호다 */
function moved(e: Edge, map: (x: number, y: number) => readonly [number, number], flip: boolean): Edge {
  const [[ax, ay], [bx, by]] = [map(e.ax, e.ay), map(e.bx, e.by)];
  if (!e.r) return lineEdge(ax, ay, bx, by);
  const [cx, cy] = map(e.cx, e.cy);
  return { ...arcEdge(cx, cy, e.r, Math.atan2(ay - cy, ax - cx), flip ? -e.sweep : e.sweep), ax, ay, bx, by };
}
/** 축의 위쪽만(w ≥ 0). 걸친 것은 축에서 자른다 */
function above(e: Edge, tol: number): Edge[] {
  if (e.r) {
    const out: Edge[] = [];
    // 축을 지나는 각에서 자른다
    const cuts = [0, 1];
    if (Math.abs(e.cy) < e.r) for (const a of [Math.asin(-e.cy / e.r), Math.PI - Math.asin(-e.cy / e.r)]) for (let k = -2; k <= 2; k++) cuts.push((a + k * 2 * Math.PI - e.a0) / e.sweep);
    const l = cuts.filter((s) => s >= 0 && s <= 1).sort((a, b) => a - b);
    for (let k = 0; k + 1 < l.length; k++) {
      const [s0, s1] = [l[k]!, l[k + 1]!];
      if (s1 - s0 < 1e-9) continue;
      if (e.cy + e.r * Math.sin(e.a0 + (e.sweep * (s0 + s1)) / 2) > 0) out.push(arcEdge(e.cx, e.cy, e.r, e.a0 + e.sweep * s0, e.sweep * (s1 - s0)));
    }
    return out;
  }
  if (e.ay >= -tol && e.by >= -tol) return [lineEdge(e.ax, Math.max(0, e.ay), e.bx, Math.max(0, e.by))];
  if (e.ay <= 0 && e.by <= 0) return [];
  const s = e.ay / (e.ay - e.by);
  const x = e.ax + (e.bx - e.ax) * s;
  return [e.ay > 0 ? lineEdge(e.ax, e.ay, x, 0) : lineEdge(x, 0, e.bx, e.by)];
}
const mirror = (e: Edge): Edge => moved(e, (x, y) => [x, -y], true);

export function readSection(a: SectionAsk): Section {
  const { tol } = a;
  const all = [...a.out, ...a.in];
  const no = (side: 'out' | 'in', fault: SectionFault, ...at: number[]): Section => ({ ok: false, side, fault, at });
  const lead = a.out.length ? 'out' : 'in';
  if (!all.length || (a.hole === false && !a.out.length)) return no('out', 'none');
  const box = all.map(boxOf).reduce((q, b) => [Math.min(q[0], b[0]), Math.min(q[1], b[1]), Math.max(q[2], b[2]), Math.max(q[3], b[3])]);
  const [lo, hi] = a.axis === 'x' ? [box[1], box[3]] : [box[0], box[2]];
  const at = typeof a.at === 'number' ? a.at : a.at === 'low' ? lo : a.at === 'high' ? hi : (lo + hi) / 2;
  const scale = a.dia ? 0.5 : 1;
  // 앞쪽이 z가 큰 쪽이다
  const [dir, span] = a.axis === 'x' ? [1, [box[0], box[2]]] : [1, [box[1], box[3]]];
  const sign = a.chuck === 'low' ? dir : -dir;
  const front = sign > 0 ? span[1]! : span[0]!;
  const length = span[1]! - span[0]!;
  if (!(length > tol)) return no(lead, 'flat');
  const turn = (x: number, y: number): readonly [number, number] => {
    const [t, s] = a.axis === 'x' ? [x, y] : [y, x];
    return [a.face + sign * (t - front), (s - at) * scale];
  };
  const flip = (a.axis === 'x') !== sign > 0;
  const sides = { out: a.out.flat().map((e) => moved(e, turn, flip)), in: a.hole === false ? [] : a.in.flat().map((e) => moved(e, turn, flip)) };
  const half = (v: number): number => Math.max(0, v - tol * scale);
  for (const side of ['out', 'in'] as const) {
    const l = sides[side];
    if (!l.length) continue;
    if (a.dia && l.some((e) => e.r)) return no(side, 'arc', ...((e) => [e.cx, e.r * 2])(l.find((e) => e.r)!));
    const b = boxOf(l);
    const [up, down] = [half(b[3]), half(-b[1])];
    if (!a.whole && up && down) return no(side, 'both', 2 * b[3], -2 * b[1]);
    if (a.whole && (!up || !down)) return no(side, 'half', at);
  }
  // 반쪽이면 그려진 쪽이 위가 되게
  const snug = tol * scale;
  const low = !a.whole && -boxOf([...sides.out, ...sides.in])[1] > snug;
  /** 그 쪽의 겉: 바깥은 가장 먼 것, 안은 가장 가까운 것(w = −거리) */
  const surface = (l: readonly Edge[], side: 'out' | 'in', under: boolean, lean = 0): Climbed | null => {
    const half = (list: readonly Edge[]): Edge[] => list.flatMap((e) => above(under ? mirror(e) : e, snug));
    const upper = half(l);
    return climb(side === 'out' ? upper : throughEdges(upper.map(mirror), half(sides.out), snug), 1e-3 / a.mm, lean);
  };
  const form: Partial<Record<'out' | 'in', TurnForm>> = {};
  for (const side of ['out', 'in'] as const) {
    const l = sides[side];
    if (!l.length) continue;
    const got = surface(l, side, low);
    if (!got) return no(side, 'flat');
    /** 막힌 구멍의 바닥. 그 너머의 빈 데는 끊긴 선이 아니다 */
    const shut = side === 'in' && a.far ? got.edges.find((e) => e.by >= -snug)?.bx : undefined;
    const wide = got.gaps.find(([z0, z1]) => z0 - z1 > tol && !(shut !== undefined && z0 <= shut + tol));
    if (wide) return no(side, 'gap', wide[0], wide[1]);
    if (got.front < a.face - tol) return no(side, 'mouth', got.front, a.face);
    if (a.whole) {
      const other = surface(l, side, true);
      const bad = other && uneven(l, side, snug);
      if (!other || bad) return no(side, 'uneven', ...(bad ?? [got.front, 0, 0]));
    }
    let { edges, dips } = got;
    // 바닥 너머의 선들까지 함께 두르면 두 구멍이 비스듬히 이어진다
    let bare = surface(shut === undefined ? l : l.filter((e) => Math.min(e.ax, e.bx) >= shut - tol), side, low, Infinity)!.edges;
    // 꼭 앞면에서 시작하게(끝이 잇는 거리 안에서 벌어진 선)
    const fore = (q: Edge[]): Edge[] => (q.length && Math.abs(q[0]!.ax - a.face) > 0 ? [{ ...q[0]!, ax: a.face }, ...q.slice(1)] : q);
    [edges, bare] = [fore(edges), fore(bare)];
    // 구멍의 바닥: 축에 닿은 데부터는 살이다
    if (side === 'in') {
      let n = 0;
      while (n < edges.length && edges[n]!.by < -snug) n++;
      if (!n && edges[0]!.ay >= -snug) return no(side, 'solid');
      if (n < edges.length) {
        edges = edges.slice(0, n + 1);
        // 바닥보다 척 쪽에서 가장 가까운 선은 구멍이 아니라 바깥의 것이다
        const floor = edges[n]!.bx;
        dips = dips.filter((q) => q.from > floor + 1e-7);
        let m = 0;
        while (m < bare.length && bare[m]!.by < -snug) m++;
        bare = bare.slice(0, m + 1);
      }
    }
    const stop = a.stop[side];
    if (stop !== null) {
      if (stop >= a.face - tol) return no(side, 'past', stop, a.face);
      const till = (q: Edge[]): Edge[] => q.flatMap((e): Edge[] => {
        if (e.bx >= stop - 1e-7) return [e];
        if (e.ax <= stop + 1e-7) return [];
        const w = formAt([e], stop);
        return [e.r ? ((a1) => ({ ...e, bx: stop, by: w, sweep: ((v) => (Math.abs(v) > Math.PI ? v - Math.sign(v) * 2 * Math.PI : v))(a1 - e.a0) }))(Math.atan2(w - e.cy, stop - e.cx)) : lineEdge(e.ax, e.ay, stop, w)];
      });
      const more = (q: Edge[]): Edge[] => {
        const last = q[q.length - 1]!;
        if (!(last.bx > stop + 1e-7 && !(side === 'in' && last.by >= -snug))) return q;
        return !last.r && Math.abs(last.ay - last.by) < 1e-9 ? [...q.slice(0, -1), lineEdge(last.ax, last.ay, stop, last.by)] : [...q, lineEdge(last.bx, last.by, stop, last.by)];
      };
      [edges, bare] = [more(till(edges)), more(till(bare))];
      dips = dips.flatMap((q) => (q.from <= stop ? [] : [q.to >= stop ? q : { ...q, to: stop }]));
    }
    form[side] = { edges, dips, bare };
  }
  const every = [...sides.out, ...sides.in];
  const b = boxOf(every);
  return { ok: true, form, axis: at, most: 2 * Math.max(b[3], -b[1]), length, bore: form.in?.edges.length ? -2 * form.in.edges[0]!.ay : null, lines: low ? every.map(mirror) : every };

  /** 온 단면의 두 쪽이 다른 데: Z와 두 쪽의 지름(가장 크게 다른 데) */
  function uneven(l: readonly Edge[], side: 'out' | 'in', most: number): number[] | null {
    const halves = [false, true].map((under) => {
      const upper = l.flatMap((e) => above(under ? mirror(e) : e, most));
      return side === 'out' ? upper : upper.map(mirror);
    });
    // 들어갔다 나오는 데까지 견준다: 겉을 오르는 꼴로 만들기 앞의 가장 먼(가까운) 데
    const tops = halves.map(crest);
    const marks = [...new Set(tops.flatMap((t) => t.marks))].sort((p, q) => q - p);
    let worst: number[] | null = null;
    let far = 2 * most;
    const look = (z: number): void => {
      const [p, q] = [tops[0]!.at(z), tops[1]!.at(z)];
      // 곧추선 데의 곁에서는 자리가 조금 어긋난 것을 봐준다
      const near = (t: (typeof tops)[0], v: number): number => [-most, 0, most].reduce((d, by) => Math.min(d, Math.abs(t.at(z + 2 * by) - v)), Infinity);
      const d = Math.max(near(tops[1]!, p), near(tops[0]!, q));
      if (Number.isFinite(d) ? d > far : Number.isFinite(p) !== Number.isFinite(q) && !Number.isFinite(near(tops[1]!, p))) [far, worst] = [Number.isFinite(d) ? d : Infinity, [z, 2 * Math.abs(Number.isFinite(p) ? p : 0), 2 * Math.abs(Number.isFinite(q) ? q : 0)]];
    };
    for (let k = 0; k + 1 < marks.length; k++) if (marks[k]! - marks[k + 1]! > most) for (const s of [0.02, 0.25, 0.5, 0.75, 0.98]) look(marks[k]! + (marks[k + 1]! - marks[k]!) * s);
    return worst;
  }
}
/**
 * 안의 선들(w = −거리)에서 보이는 모서리를 뺀다. 곧추선 선의 바로 척 쪽에 바깥의 겉이 아닌 선이 축에서 떨어져 이어지면 구멍은 거기서 끝나지 않는다: 그 자리의 곧추선 선은 모두 뺀다.
 * 계단의 턱까지 빠져도 climb이 이웃한 두 높이를 곧게 잇는다. 모서리를 여러 토막으로 나눠 그렸을 수 있으므로 축에 닿는지는 보지 않는다
 */
function throughEdges(l: readonly Edge[], out: readonly Edge[], tol: number): Edge[] {
  const upright = (e: Edge): boolean => !e.r && Math.abs(e.ax - e.bx) <= 1e-3 * tol;
  if (!l.some(upright)) return [...l];
  const [near, far] = [crest(l), crest(out)];
  return l.filter((e) => {
    if (!upright(e)) return true;
    const z = Math.min(e.ax, e.bx) - 2 * tol;
    const r = -near.at(z);
    return !(Number.isFinite(r) && r > tol && Math.abs(r - far.at(z)) > tol);
  });
}
/** z마다의 가장 높은 데(오르는 꼴로 만들지 않은 것) */
function crest(l: readonly Edge[]): { at(z: number): number; marks: number[] } {
  const rows = l.map((e) => ({ e, b: boxOf([e]) }));
  const marks = rows.flatMap(({ b }) => [b[0], b[2]]);
  // 자리마다 모든 선을 훑지 않게 Z의 칸에 나눠 담는다
  const [from, to] = marks.reduce(([p, q], z) => [Math.min(p, z), Math.max(q, z)], [Infinity, -Infinity]);
  const size = Math.max(1e-9, (to - from) / Math.min(4096, l.length));
  const bins: (typeof rows)[] = [];
  const bin = (z: number): number => Math.floor((z - from) / size);
  for (const r of rows) for (let k = bin(r.b[0]); k <= bin(r.b[2]); k++) (bins[k] ??= []).push(r);
  return {
    marks,
    at(z) {
      let most = -Infinity;
      for (const { e, b } of bins[bin(z)] ?? []) {
        if (b[2] < z || b[0] > z || b[2] - b[0] < 1e-7) continue;
        if (!e.r) most = Math.max(most, e.ay + ((e.by - e.ay) * (z - e.ax)) / (e.bx - e.ax));
        else
          for (const up of [1, -1]) {
            const y = e.cy + up * Math.sqrt(Math.max(0, e.r * e.r - (z - e.cx) ** 2));
            const turn = ((Math.atan2(y - e.cy, z - e.cx) - e.a0) * Math.sign(e.sweep) + 4 * Math.PI) % (2 * Math.PI);
            if (turn <= Math.abs(e.sweep) + 1e-9 || turn > 2 * Math.PI - 1e-9) most = Math.max(most, y);
          }
      }
      return most;
    },
  };
}
