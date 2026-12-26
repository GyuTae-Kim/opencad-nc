/**
 * 636차: 선반 프로그램에서 자로 잴 수 있는 치수 — 다 깎은 회전체의 옆 모습(src/sim/turn-shape.ts)에서 원기둥과 앞면을 찾고, 그 자리에 마지막으로 닿은 줄과 보정을 붙인다(순수 셈 — src/app/gauge-ui.ts가 부른다).
 *
 * 옆 모습은 칸으로 나눈 것이 아니라 날이 지난 자리 그대로라, 지름과 길이가 프로그램의 값과 같다. 테이퍼와 원호는 보지 않는다(노즈 R과 함께 변한다).
 * X의 보정을 지름으로 1 늘리면 날이 X+로 0.5 가므로 외경도 내경도 지름이 1 커진다. Z의 보정을 1 늘리면 그 면이 앞으로 1 간다. 두 면을 같은 보정으로 깎았으면 사이의 길이는 변하지 않는다.
 *
 * 일의 양: 옆 모습의 선의 수 × 이동의 수(둘 다 한 번씩만 본다).
 */
import { LATHE_TIP } from './comp';
import { FLAG_MACHINE_EST, MOVE_RAPID } from './model';
import { STEP } from './place';
import type { GaugeFace, GaugeReg, GaugeSpot, LockWhy, SpotKind } from './gauge';
import { faceTerms, faceWhy } from './gauge';
import type { TurnLoop } from './sim/turn-shape';
import { SKIN_RAW } from './sim/turn-solid';
import type { TurnTool } from './sim/turn';

export interface TurnGauge {
  loops: readonly TurnLoop[];
  /** 적힌 길(X는 반지름) */
  moves: { count: number; kind: ArrayLike<number>; points: Float64Array; arc: ArrayLike<number>; tool: ArrayLike<number>; flags: ArrayLike<number> };
  line(move: number): number;
  tools: ReadonlyMap<number, TurnTool>;
  /** 그 이동에서 켜진 보정. 끈 채 깎았거나 어느 칸인지 모르면 그 까닭 */
  regs(move: number): { x: GaugeReg; z: GaugeReg } | LockWhy;
  /** 소재의 크기를 정했나(어림이면 깎지 않은 면에서 잰 길이를 내지 않는다) */
  sure: boolean;
  inch: boolean;
}

interface Edge {
  /** 원기둥이면 반지름, 앞면이면 Z */
  at: number;
  from: number;
  to: number;
  /** 원기둥: 살이 안쪽에 있다(외경). 앞면: 살이 뒤(−Z)에 있다 */
  solid: boolean;
  raw: boolean;
}

export function* turnSpots(g: TurnGauge): Generator<void, { regs: Map<string, GaugeReg>; find(nominal: number | null, within: number, line?: number): GaugeSpot[]; edges: number }> {
  const { moves: m } = g;
  const mm = g.inch ? 1 / 25.4 : 1;
  const same = 0.002 * mm;
  const [rolls, faces]: Edge[][] = [[], []];
  for (const { points, skin } of g.loops) {
    const n = points.length / 2;
    for (let k = 0; k < n; k++) {
      const q = (k + 1) % n;
      const [z0, r0, z1, r1] = [points[k * 2]!, points[k * 2 + 1]!, points[q * 2]!, points[q * 2 + 1]!];
      const raw = skin[k] === SKIN_RAW;
      // 살은 가는 쪽의 왼쪽에 있다
      if (Math.abs(r1 - r0) < same / 4 && Math.abs(z1 - z0) > 0.1 * mm && r0 > same) rolls!.push({ at: (r0 + r1) / 2, from: Math.min(z0, z1), to: Math.max(z0, z1), solid: z1 < z0, raw });
      else if (Math.abs(z1 - z0) < same / 4 && Math.abs(r1 - r0) > 0.05 * mm) faces!.push({ at: (z0 + z1) / 2, from: Math.min(r0, r1), to: Math.max(r0, r1), solid: r1 > r0, raw });
    }
  }
  yield;
  /** 선마다 그 자리에 닿은 이동: 공구와 보정마다 마지막 것(T0101과 T0111은 고칠 칸이 다르다) */
  interface Touch {
    move: number;
    who: string;
    tool: number;
    from: number;
    to: number;
    /** 선을 따라 간 이동인가(끝점만 닿았으면 거짓) */
    runs: boolean;
    /** 그 이동의 X나 Z. 옆 모습의 선은 원호를 줄이며 0.0005쯤 기울 수 있어, 치수는 프로그램의 값으로 말한다 */
    at: number;
  }
  const touch = new Map<Edge, Touch[]>();
  const order = [...rolls!.map((e) => [e, 0] as const), ...faces!.map((e) => [e, 1] as const)].filter(([e]) => !e.raw).sort((a, b) => a[0].at - b[0].at);
  const firstAt = (v: number): number => {
    let [lo, hi] = [0, order.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (order[mid]![0].at < v - same) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const whoOf = (i: number): string => {
    const r = g.regs(i);
    return `${m.tool[i]} ${typeof r === 'string' ? r : r.x.id}`;
  };
  /** 이동 i가 u ~ v를 지나며(runs) at에서 난 면이나 원기둥 */
  const land = (i: number, roll: 0 | 1, at: number, u: number, v: number, runs: boolean, t: TurnTool): void => {
    const wide = roll === 0 && t.kind === 'groove' ? t.size : roll === 1 && t.kind === 'face' ? t.size : 0;
    for (let k = firstAt(at); k < order.length && order[k]![0].at <= at + same; k++) {
      const [e, kind] = order[k]!;
      if (kind !== roll) continue;
      const [from, to] = runs ? [Math.min(u, v) - wide, Math.max(u, v) + wide] : [v - wide - t.r - same, v + wide + t.r + same];
      if (Math.min(to, e.to) - Math.max(from, e.from) < -same) continue;
      const list = touch.get(e) ?? [];
      const now: Touch = { move: i, who: whoOf(i), tool: m.tool[i]!, from: Math.max(from, e.from), to: Math.min(to, e.to), runs, at };
      const old = list.find((q) => q.who === now.who);
      if (old && old.runs && !runs) continue;
      // 같은 날이 그 면을 되짚어 나오는 길은 면을 낸 줄이 아니다
      if (old && old.runs === runs && old.from <= now.from + same && old.to >= now.to - same) continue;
      if (old && old.runs === runs) [now.from, now.to] = [Math.min(now.from, old.from), Math.max(now.to, old.to)];
      // 뒤에서 온 공구가 앞의 것이 지난 데를 모두 지났으면 앞의 것은 남지 않는다
      touch.set(e, [...list.filter((q) => q.who !== now.who && !(runs && q.from >= now.from - same && q.to <= now.to + same)), now]);
    }
  };
  for (let i = 0; i < m.count; i++) {
    if (i % STEP === STEP - 1) yield;
    if (m.kind[i] === MOVE_RAPID || m.flags[i]! & FLAG_MACHINE_EST) continue;
    const t = g.tools.get(m.tool[i]!);
    if (!t || t.kind === 'live' || t.kind === 'none') continue;
    const [x0, z0, x1, z1] = [Math.abs(m.points[i * 3]!), m.points[i * 3 + 2]!, Math.abs(m.points[i * 3 + 3]!), m.points[i * 3 + 5]!];
    const tip = LATHE_TIP[t.tip] ?? LATHE_TIP[4]!;
    for (const roll of [0, 1] as const) {
      // 원기둥은 X가, 앞면은 Z가 그 자리에서 끝난다
      const [a, b, u, v] = roll ? [z0, z1, x0, x1] : [x0, x1, z0, z1];
      const runs = Math.abs(b - a) < same && Math.abs(v - u) > same;
      land(i, roll, b, u, v, runs, t);
      // 폭이 있는 날은 적힌 귀의 건너편 귀로도 면을 낸다(홈의 다른 쪽 벽)
      const other = roll && t.kind === 'groove' ? tip[0] : !roll && t.kind === 'face' ? tip[1] : 0;
      if (other && t.size > 0) land(i, roll, b - other * t.size, u, v, runs, t);
    }
  }
  const regs = new Map<string, GaugeReg>();
  const use = (r: GaugeReg): string => {
    if (!regs.has(r.id)) regs.set(r.id, r);
    return r.id;
  };
  /** 선을 깎은 것마다. 길을 따라 지난 것이 있으면 끝점만 닿은 것은 뺀다 */
  const ends = (e: Edge, roll: boolean): { f: GaugeFace; at: number }[] => {
    if (e.raw) return [{ f: { tool: -1, line: -1, terms: [], why: 'raw' }, at: e.at }];
    const all = touch.get(e) ?? [];
    const own = all.some((q) => q.runs) ? all.filter((q) => q.runs) : all;
    const out = own.map((q): { f: GaugeFace; at: number } => {
      const r = g.regs(q.move);
      if (typeof r === 'string') return { f: { tool: q.tool, line: g.line(q.move), terms: [], why: r }, at: q.at };
      const k = roll ? Math.sign(m.points[q.move * 3 + 3]! + m.points[q.move * 3]!) || 1 : 1;
      return { f: { tool: q.tool, line: g.line(q.move), terms: [{ reg: use(roll ? r.x : r.z), k }], why: null }, at: q.at };
    });
    if (out.length || !roll) return out;
    // 드릴이 낸 구멍의 벽
    const drill = [...g.tools].find(([, t]) => t.kind === 'drill' && Math.abs(t.size / 2 - e.at) < same);
    return drill ? [{ f: { tool: drill[0], line: drillLine(drill[0]), terms: [], why: 'drill' }, at: drill[1].size / 2 }] : [];
  };
  function drillLine(tool: number): number {
    for (let i = m.count - 1; i >= 0; i--) if (m.tool[i] === tool && m.kind[i] !== MOVE_RAPID) return g.line(i);
    return -1;
  }
  const spot = (kind: SpotKind, value: number, list: GaugeFace[], signs: readonly number[], at: [number, number, number]): GaugeSpot => {
    const terms = faceTerms(list, signs);
    const why = terms.length ? null : faceWhy(list);
    return { id: `${kind} ${value.toFixed(3)} ${list.map((f) => f.line).join(' ')} ${at.map((v) => Math.round(v / same / 4)).join(' ')}`, kind, value, faces: list, terms, org: null, why, at };
  };
  const round: GaugeSpot[] = [];
  for (const e of rolls!) for (const { f, at } of ends(e, true)) if (f.tool >= 0) round.push(spot(e.solid ? 'od' : 'id', 2 * at, [f], [1], [at, 0, (e.from + e.to) / 2]));
  yield;
  const planes = faces!.flatMap((e) => ends(e, false).map((x) => ({ e, ...x })));
  function find(nominal: number | null, within: number, line = -1): GaugeSpot[] {
    const ok = (v: number): boolean => v > same && (nominal === null || Math.abs(v - nominal) <= within + 1e-9);
    const mine = (s: GaugeSpot): boolean => line < 0 || s.faces.some((f) => f.line === line);
    const out = round.filter((s) => ok(s.value) && mine(s));
    for (const a of planes)
      for (const b of planes) {
        const v = b.at - a.at;
        if (!ok(v) || (a.e.raw && b.e.raw) || ((a.e.raw || b.e.raw) && !g.sure)) continue;
        const s = spot('length', v, [a.f, b.f], [-1, 1], [(a.e.from + a.e.to) / 2, 0, (a.at + b.at) / 2]);
        if (mine(s)) out.push(s);
      }
    return out;
  }
  return { regs, find, edges: rolls!.length + faces!.length };
}
