/**
 * 640차: 프로그램이 부르는 공구를 가진 다른 공구로 바꿔 끼웠을 때(순수 셈 — 화면은 src/app/swap-ui.ts, 새 S와 F를 적은 글은 src/swap-feeds.ts).
 *
 * | 갈래 | 써도 되나 |
 * |---|---|
 * | 드릴 · 탭 · 리머 · 보링 | 지름(탭은 피치도)이 같아야 한다. 끝각만 다르면 온 지름의 깊이가 같아지게 Z를 고칠 만큼 |
 * | 밀링 · V날 | 두 공구로 끝까지 깎은 모양을 견준다(src/sim/shape.ts). 다르면 쓸 수 없다 |
 *
 * **반경 보정**: 값을 아는 구간은 기계의 값(D)을 반지름의 차이만큼 바꾼다고 보고 옮긴 길을 다시 짓는다(shiftPlan). 켜지 않은 길은 공구의 가운데가 적힌 것이라 그대로 가고, 벽이 반지름의 차이만큼 어긋난다.
 * 가는 공구가 보정으로 안쪽 귀를 더 파는 것은 프로그램에 적힌 윤곽 안이라 쓸 수 없는 까닭은 아니다: 처음 쪽에도 그 길을 더해(legit) 견준다. 굵은 공구에는 하지 않는다 — 맞은편 벽을 파는 것이 묻힌다.
 * 다만 도면에 귀의 반지름이 있으면 불량이므로, 더 파인 귀를 따로 재어(corners) 늘 말한다. 윤곽은 바닥 귀(코너 R)를 말해 주지 않으므로, 더하는 길의 날은 처음 공구의 바닥 꼴이다: 바닥 귀가 더 파이는 것은 어긋남이다.
 *
 * **어긋난 크기**(placesOf): 높이의 차이는 벽에서 벽의 높이만큼이 되므로, 더 깎은 쪽의 겉에서 다른 쪽의 겉까지의 가장 먼 거리를 잰다:
 * 가운데 길의 벽은 반지름의 차이, 보정을 켠 직각의 귀와 코너 R이 남긴 데는 (√2 − 1) × 반지름의 차이, 바닥은 높이의 차이.
 *
 * **회전수와 이송**: 절삭 속도와 날 하나의 이송을 지킨다. S = 처음 S × 처음 지름 ÷ 새 지름(주축의 한도까지), F = 날 하나의 이송 × 새 날 수 × 새 S. 드릴 · 리머는 회전당 이송을, 탭은 피치를 지킨다.
 *
 * 모르는 것이 있으면 써도 된다고 하지 않는다(ask).
 */
import { roundDown } from './feeds';
import type { HoleTool } from './holes';
import { FLAG_CYCLE, FLAG_INVERSE_TIME, FLAG_MACHINE_EST, FLAG_PER_REV, FLAG_START_EST, MOVE_ARC, MOVE_DRILL, MOVE_RAPID } from './model';
import { eachChord, type SimMoves } from './sim/engine';
import { toFacePoint } from './sim/face';
import type { GridSpec } from './sim/grid';
import { lowAt, type ShapeInput, type ShapePlace, type ShapeSide } from './sim/shape';
import { prepareTool, type PreparedTool, type SimTool, type SimToolRow } from './sim/tool';
import { viaOf, widenMoves, type CompPlan, type CompVia } from './sim/via';

// ───────────────────────── 가진 공구 ─────────────────────────

export const OWN_KINDS = ['flat', 'ball', 'bull', 'drill', 'cone', 'tap', 'ream'] as const;
export type OwnKind = (typeof OWN_KINDS)[number];
/** 가진 공구 하나. 길이는 mm, 모르면 null */
export interface OwnTool {
  name: string;
  kind: OwnKind;
  dia: number | null;
  corner: number | null;
  angle: number | null;
  teeth: number | null;
  /** 날 길이 · 자루 지름 · 공구 끝에서 홀더까지 · 홀더 지름 */
  flute: number | null;
  shank: number | null;
  reach: number | null;
  holder: number | null;
  pitch: number | null;
}
type Family = 'mill' | 'drill' | 'cone' | 'tap' | 'ream' | 'bore' | 'thread';
export const ownFamily = (k: OwnKind): Family => (k === 'flat' || k === 'ball' || k === 'bull' ? 'mill' : k);
/** 프로그램의 공구 하나 */
export interface WasTool {
  number: number;
  family: Family;
  tool: SimTool;
  /** 모르면 0(피치는 mm) */
  teeth: number;
  pitch: number;
  /** 지름 · 날 끝의 꼴 · 끝각을 아는가(앱이 어림한 것이 아닌가) */
  sure: { dia: boolean; kind: boolean; angle: boolean };
}
export function wasOf(row: SimToolRow, hole: HoleTool | undefined, blunt: boolean, inch: boolean): WasTool {
  const { tool } = row;
  const k = hole?.kind;
  const said = hole?.by === 'name' || hole?.by === 'cycle';
  const cone = tool.kind === 'drill';
  const family: Family = k === 'tap' || k === 'thread' ? k : said && (k === 'ream' || k === 'bore') ? k : cone ? (k === 'center' || k === 'csink' || tool.angle <= 100 ? 'cone' : 'drill') : k === 'drill' && row.kindFrom !== 'user' ? 'drill' : 'mill';
  const told = row.kindFrom === 'user' || /\d{2,3}\s*(?:°|DEG|도|度)/i.test(hole?.name ?? '');
  return { number: row.number, family, tool: { ...tool, ...(family === 'drill' || family === 'cone' ? { kind: 'drill', angle: hole?.angle ?? tool.angle } : {}) }, teeth: row.teeth, pitch: (hole?.tap?.pitch ?? 0) * (inch ? 25.4 : 1), sure: { dia: row.diameterFrom !== 'default', kind: !blunt, angle: told } };
}
/** 문서의 단위로 옮긴 날. 자루와 홀더까지의 길이는 재는 쪽(kit.ts slid)이 따로 본다 */
export function simOf(o: OwnTool, inch: boolean): SimTool {
  const u = (v: number | null): number => (v ?? 0) / (inch ? 25.4 : 1);
  const kind = o.kind === 'flat' || o.kind === 'ball' || o.kind === 'bull' ? o.kind : 'drill';
  const r = u(o.dia) / 2;
  return { kind, diameter: u(o.dia), corner: kind === 'ball' ? r : kind === 'bull' ? Math.min(r, u(o.corner)) : 0, angle: o.angle ?? 118, ...(o.shank ? { shankDia: u(o.shank) } : {}), ...(o.holder ? { holderDia: u(o.holder) } : {}) };
}

// ───────────────────────── 가공마다 ─────────────────────────

/** 이어진 가공 하나에서 길이 어떻게 적혔나(길이는 문서의 단위) */
interface SwapOp {
  first: number;
  end: number;
  /** 반경 보정으로 옮기는 길(값을 앎 · 모름), 공구의 가운데 길, 구멍 */
  dial: number;
  lost: number;
  plain: number;
  holes: number;
}
type Path = Pick<SimMoves, 'count' | 'kind' | 'points' | 'tool' | 'flags' | 'arc'>;
/** 공구 하나의 가공들. 공구를 부를 때마다, 그 안에서는 stops(멈춤 · 회전수가 바뀐 이동)에서 나눈다 */
export function opsOf(m: Path, tool: number, plan: CompPlan | null, stops: readonly number[], lengthOf: (i: number) => number): SwapOp[] {
  const state = new Uint8Array(m.count);
  for (const s of plan?.steps ?? []) if (s.tool === tool && !fixedZero(s)) state.fill(s.why === 'ask' || s.why === 'cone' ? 2 : 1, s.run.first, Math.min(s.run.end, m.count));
  const cuts = new Set(stops);
  const out: SwapOp[] = [];
  let op: SwapOp | null = null;
  for (let i = 0; i < m.count; i++) {
    if (m.tool[i] !== tool) {
      op = null;
      continue;
    }
    if (!op || cuts.has(i)) out.push((op = { first: i, end: i, dial: 0, lost: 0, plain: 0, holes: 0 }));
    op.end = i + 1;
    if (m.kind[i] === MOVE_RAPID || m.flags[i]! & FLAG_MACHINE_EST) continue;
    if (m.kind[i] === MOVE_DRILL) op.holes++;
    else if (!(m.flags[i]! & FLAG_CYCLE) || state[i]) op[state[i] === 1 ? 'dial' : state[i] ? 'lost' : 'plain'] += lengthOf(i);
    else op.plain += lengthOf(i);
  }
  return out.filter((o) => o.dial || o.lost || o.plain || o.holes);
}
/** D0이라고 적어 보정을 끈 것과 같은 구간 */
const fixedZero = (s: CompPlan['steps'][0]): boolean => s.why === 'given' && !s.radius;

/** 보정 값 하나를 얼마로 바꾸나. where = 기계의 칸 · 프로그램의 글 · 공구 표의 반지름 */
interface Dial {
  where: 'machine' | 'program' | 'table';
  /** 칸의 이름이나 프로그램이 적은 글 */
  slot: string;
  line: number;
  from: number;
  to: number;
  /** 다른 공구도 이 칸을 쓴다: 바꾸면 그 공구의 벽이 어긋난다 */
  shared: boolean;
}
/** 공구의 반지름이 dr만큼 달라진 계획: 값을 아는 구간마다 옮긴 거리를 dr만큼 바꾼다. lost = 값을 몰라 바꿀 수 없는 구간의 첫 줄(없으면 −1) */
export function shiftPlan(plan: CompPlan, tool: number, dr: number, heidenhain: boolean): { plan: CompPlan; dials: Dial[]; lost: number } {
  const dials: Dial[] = [];
  let lost = -1;
  const steps = plan.steps.map((s) => {
    if (s.tool !== tool || fixedZero(s)) return s;
    if (s.why === 'ask' || s.why === 'cone') {
      if (lost < 0) lost = s.run.line;
      return s;
    }
    const where = s.why === 'given' ? 'program' : heidenhain ? 'table' : 'machine';
    const slot = where === 'program' ? s.run.source : (s.run.slot ?? '');
    const own = s.radius - (where === 'program' ? 0 : (s.run.delta ?? 0));
    // 끝자리만 다른 같은 값이 두 줄로 갈리지 않게 직접 견준다
    if (!dials.some((q) => q.where === where && q.slot === slot && Math.abs(q.from - own) < 1e-6)) dials.push({ where, slot, line: s.run.line, from: own, to: own + dr, shared: where === 'machine' && plan.steps.some((q) => q.tool !== tool && q.run.slot === slot) });
    return { ...s, radius: s.radius + dr };
  });
  return { plan: { ...plan, steps }, dials, lost };
}

// ───────────────────────── 두 모양 ─────────────────────────

interface SwapSides {
  input: ShapeInput;
  /** 쪽마다 견준 이동 → 프로그램의 이동 */
  own: readonly [Int32Array, Int32Array];
  /** 처음 쪽과, 거기에 윤곽 안의 길(legit)을 더한 쪽: 더 파이는 안쪽 귀. 더한 것이 없으면 없음 */
  corners?: Omit<SwapSides, 'corners'>;
}
interface SwapBase {
  /** 고른 면만 남긴 이동(프로그램의 번호) */
  moves: SimMoves;
  spec: GridSpec;
  tools: readonly { number: number; tool: SimTool }[];
  defaultTool: SimTool;
  /** 바꾸기 앞과 뒤의 보정 계획과 옮긴 길 */
  was: CompVia | null;
  now: CompVia | null;
}
/** 처음 공구로 깎는 쪽과 바꾼 공구로 깎는 쪽. legit = 보정을 켠 구간들(가는 공구일 때만): 그 길은 처음 쪽에도 더한다 */
function swapSides(b: SwapBase, tool: number, next: SimTool, tol: number, legit: readonly (readonly [first: number, end: number])[]): SwapSides {
  // 어디서 오는지 모르는 급속은 깎지 않는다(시작점이 화면의 원점이라 소재를 가로지른 것처럼 된다)
  const flags = Uint16Array.from(b.moves.flags);
  for (let i = 0; i < b.moves.count; i++) if (b.moves.kind[i] === MOVE_RAPID && flags[i]! & FLAG_START_EST) flags[i] = flags[i]! | FLAG_MACHINE_EST;
  const moves = { ...b.moves, flags };
  const plain = Int32Array.from({ length: moves.count }, (_, i) => i);
  const [wide, own] = [b.was, b.now].reduce<[SimMoves[], Int32Array[]]>(([w, o], v) => [[...w, v ? widenMoves(moves, v) : moves], [...o, v ? v.of : plain]], [[], []]);
  /** 더한 길의 공구 번호(파일에 없는 것) */
  const spare = b.tools.reduce((n, t) => Math.max(n, t.number), tool) + 1;
  let [first, of] = [wide[0]!, own[0]!];
  const old = b.tools.find((t) => t.number === tool)!.tool;
  if (legit.length && b.now) {
    const take = new Uint8Array(wide[1]!.count);
    // 들어가는 이동은 보정이 켜지는 비스듬한 길이라 윤곽을 따르지 않는다
    for (const [from, end] of legit) take.fill(1, b.now.at[Math.min(from + 1, moves.count)]!, b.now.at[Math.min(end, moves.count)]!);
    [first, of] = joinMoves(first, wide[1]!, take, spare, of, own[1]!);
  }
  const bare = (t: SimTool): PreparedTool => prepareTool({ kind: t.kind, diameter: t.diameter, corner: t.corner, angle: t.angle, ...(t.tip ? { tip: t.tip } : {}) });
  const blade = (number: number, t: SimTool, p = bare(t)): ShapeSide['tools'][0] => ({ number, tool: p, key: JSON.stringify(p) });
  const all = [...b.tools, ...(b.tools.some((t) => t.number === -1) ? [] : [{ number: -1, tool: b.defaultTool }])];
  // 윤곽 안의 길은 새 공구의 굵기에 처음 공구의 바닥 귀. 처음의 R이 새 공구보다 굵으면(볼) 벽에 닿는 데를 맞춘 꼴이라 flat이 음수다: 가운데는 처음 공구가 지나간 것보다 높아 상관없다
  const [r, rc] = [next.diameter / 2, Math.max(roundOf(old), roundOf(next))];
  const inside: PreparedTool = rc > 0 ? { code: 2, r, rc, flat: r - rc, slope: 0 } : bare(next);
  const was = all.map((t) => blade(t.number, t.tool));
  const a: ShapeSide = { moves: first, tools: [...was, blade(spare, next, inside)], scale: 1 };
  const c: ShapeSide = { moves: wide[1]!, tools: all.map((t) => blade(t.number, t.number === tool ? next : t.tool)), scale: 1 };
  const more = first === wide[0] ? {} : { corners: { input: { spec: b.spec, tol, sides: [{ moves: wide[0]!, tools: was, scale: 1 }, a] }, own: [own[0]!, of] as const } };
  return { input: { spec: b.spec, tol, sides: [a, c] }, own: [of, own[1]!], ...more };
}
interface SwapAsk extends Omit<SwapBase, 'was' | 'now'> {
  /** 해석 결과(보정으로 옮긴 길을 다시 짓는 데) */
  nc: Parameters<typeof viaOf>[0];
  comp: { plan: CompPlan; via: CompVia | null; warnings: readonly string[] } | null;
  number: number;
  /** 지금 공구(파일과 공구 표, 직접 넣은 값까지 — wasOf)와 바꿀 공구 */
  tool: SimTool;
  next: SimTool;
  tol: number;
  lineText?: (line: number) => string;
  /** Sinumerik 글(원호에서 이송을 어디에 맞추는지) */
  source?: string;
}
interface SwapReady extends Pick<SwapFacts, 'dials' | 'lost' | 'warnings' | 'miter'> {
  sides: SwapSides;
  via: CompVia | null;
}
/** 보정 값을 바꾼 길을 짓고 견줄 두 쪽을 만든다 */
export function prepareSwap(a: SwapAsk): SwapReady {
  const { comp, nc, number, next, tool: old } = a;
  const tools = a.tools.map((t) => (t.number === number ? { number, tool: old } : t));
  // V날은 끝에서 잰 지름이 공구의 굵기와 상관없이 같다: 보정 값도 그대로다
  const dr = old.kind === 'drill' ? 0 : (next.diameter - old.diameter) / 2;
  const via = comp?.via ?? null;
  if (!comp) return { sides: swapSides({ ...a, tools, was: null, now: null }, number, next, a.tol, []), via, dials: [], lost: -1, warnings: [], miter: 0 };
  const { plan, dials, lost } = shiftPlan(comp.plan, number, dr, nc.dialect === 'heidenhain');
  const again = Math.abs(dr) > 1e-9 ? viaOf(nc, plan, a.lineText, a.source) : null;
  const now = Math.abs(dr) > 1e-9 ? (again?.via ?? null) : via;
  const known = new Set(comp.warnings);
  // 가는 공구가 보정으로 안쪽 귀를 더 파는 것은 도면의 윤곽 안이다. 적힌 길이 이미 옮긴 공구 중심의 길이면(옮긴 거리가 반지름의 반도 안 됨) 윤곽이 어딘지 모른다
  const legit = dr < -1e-9 ? comp.plan.steps.flatMap((s) => (s.tool === number && s.radius >= old.diameter / 4 && s.why !== 'ask' && s.why !== 'cone' ? [[s.run.first, s.run.end] as const] : [])) : [];
  return { sides: swapSides({ ...a, tools, was: via, now }, number, next, a.tol, legit), via: now, dials, lost, warnings: (again?.warnings ?? []).filter((w) => !known.has(w)), miter: miterOf(nc, plan, number) };
}
/**
 * 이미 옮겨 낸 공구 중심의 길에 가는 공구의 차이를 음수로 넣으면, 옮기는 쪽에서 안쪽 귀는 바깥 귀가 된다. 기계는 그 귀를 원호로 돌기도(여기서 셈한 길), 두 직선을 늘여 만나는 데까지 가기도 한다.
 * 뒤의 것이면 귀를 이만큼 더 판다: 옮긴 거리 × (1 ÷ cos(꺾인 각 ÷ 2) − 1), 직각보다 날카로우면 직각의 것. 그런 귀가 없으면 0
 */
function miterOf({ moves: m, arcs }: SwapAsk['nc'], plan: CompPlan, tool: number): number {
  let most = 0;
  for (const { run, tool: t, radius } of plan.steps) {
    if (t !== tool || !(radius < -1e-9) || run.frame || run.plane) continue;
    /** 옮기는 쪽: 1 왼쪽 */
    const side = (run.side === 1) !== !!run.mirror ? -1 : 1;
    /** 이동의 처음과 끝에서 가는 쪽 */
    const way = (i: number, end: 0 | 3): [number, number] => {
      const p = (a: number): number => m.points[i * 3 + a]!;
      const a = m.arc[i]!;
      if (m.kind[i] !== MOVE_ARC || a < 0 || arcs.plane[a]) return [p(3) - p(0), p(4) - p(1)];
      const s = Math.sign(arcs.sweep[a]!);
      return [-s * (p(end + 1) - arcs.center[a * 3 + 1]!), s * (p(end) - arcs.center[a * 3]!)];
    };
    let last: [number, number] | null = null;
    for (let i = run.first + 1; i < Math.min(run.end, m.count); i++) {
      const [now, next] = [way(i, 0), way(i, 3)];
      if (Math.hypot(now[0], now[1]) < 1e-9) continue;
      if (last) {
        const turn = Math.atan2(last[0] * now[1] - last[1] * now[0], last[0] * now[0] + last[1] * now[1]);
        if (turn * side < -1e-6) most = Math.max(most, -radius * (1 / Math.cos(Math.min(Math.abs(turn), Math.PI / 2) / 2) - 1));
      }
      last = next;
    }
  }
  return most;
}
/** a의 뒤에 b에서 고른 이동들을 공구 번호 tool로 잇는다. 건너뛰는 데는 깎지 않는 이동으로 */
function joinMoves(a: SimMoves, b: SimMoves, take: Uint8Array, tool: number, ofA: Int32Array, ofB: Int32Array): [SimMoves, Int32Array] {
  const [kind, flags, arc, tools, of]: number[][] = [[], [], [], [], []];
  const points: number[] = [];
  const base = a.arcPlane.length;
  let last = -2;
  for (let k = 0; k < b.count; k++) {
    if (!take[k] || b.kind[k] === MOVE_RAPID || b.flags[k]! & FLAG_MACHINE_EST) continue;
    const put = (e: number): void => void points.push(b.points[(k + e) * 3]!, b.points[(k + e) * 3 + 1]!, b.points[(k + e) * 3 + 2]!);
    if (k !== last + 1) {
      kind.push(MOVE_RAPID);
      flags.push(FLAG_MACHINE_EST);
      arc.push(-1);
      of.push(ofB[k]!);
      put(0);
      tools.push(tool);
    }
    kind.push(b.kind[k]!);
    flags.push(b.flags[k]!);
    arc.push(b.arc[k]! < 0 ? -1 : b.arc[k]! + base);
    of.push(ofB[k]!);
    put(1);
    tools.push(tool);
    last = k;
  }
  if (!kind.length) return [a, ofA];
  const cat = <T extends Uint8Array | Uint16Array | Int32Array | Float64Array>(x: ArrayLike<number>, y: ArrayLike<number>, make: new (n: number) => T): T => {
    const out = new make(x.length + y.length);
    out.set(x);
    out.set(y, x.length);
    return out;
  };
  const count = a.count;
  const own = <T extends { subarray(from: number, to: number): T }>(v: T, n: number): T => v.subarray(0, n);
  return [
    {
      ...a,
      count: count + kind.length,
      kind: cat(own(a.kind as Uint8Array, count), kind, Uint8Array),
      flags: cat(own(a.flags as Uint16Array, count), flags, Uint16Array),
      tool: cat(own(a.tool as Int32Array, count), tools, Int32Array),
      arc: cat(own(a.arc as Int32Array, count), arc, Int32Array),
      points: cat(own(a.points as Float64Array, (count + 1) * 3), points, Float64Array),
      arcCenter: cat(a.arcCenter, b.arcCenter, Float64Array),
      arcPlane: cat(a.arcPlane, b.arcPlane, Uint8Array),
      arcSweep: cat(a.arcSweep, b.arcSweep, Float64Array),
    },
    cat(own(ofA, count), of, Int32Array),
  ];
}

// ───────────────────────── 어긋난 크기 ─────────────────────────

export interface SwapPlace {
  /** 바꾼 공구가 더 깎은 데(거짓이면 덜 깎은 데) */
  more: boolean;
  /** 어긋난 크기: 두 겉 사이의 가장 먼 거리 */
  gap: number;
  /** 높이의 가장 큰 차이(벽이면 벽의 높이만큼) */
  high: number;
  volume: number;
  at: [number, number, number];
  /** 그렇게 깎은(덜 깎은 데면 처음 공구로 깎던) 프로그램의 이동. 모르면 −1 */
  move: number;
}
/** 자리마다 크기를 재는 수의 한도(넘으면 높이의 차이) */
const MEASURED = 200;
/** 자리 하나에서 가장자리를 훑는 토막의 수. 더 많으면 고르게 건너뛰고, 거기서 옮겨 가며 다듬는다 */
const WALKED = 6000;
/** 이보다 꺾인 데서만 공구의 둘레를 돌아 본다(코사인) */
const BENT = Math.cos(Math.PI / 18);
/** 날의 축에서 rho, 끝에서 up인 점에서 날까지의 거리(날은 위로 끝없이 이어진 것으로. 안이면 0). 날은 모두 볼록하다 */
export function toolGap(t: PreparedTool, rho: number, up: number): number {
  if (t.code === 3) {
    const [wide, e] = [t.r - t.flat, rho - t.flat];
    const top = wide * t.slope;
    if (up >= Math.max(0, e) * t.slope && rho <= t.r) return 0;
    // 옆날보다 위거나, 비탈에 내린 발이 비탈 위에 있거나, 끝이거나 귀다
    if (up >= top) return Math.max(0, rho - t.r);
    if (e <= 0) return -up;
    const w = Math.min(1, Math.max(0, (e * wide + up * top) / (wide * wide + top * top)));
    return Math.hypot(e - wide * w, up - top * w);
  }
  const flat = t.r - t.rc;
  if (t.rc > 0 && rho > flat && up < t.rc) return Math.max(0, Math.hypot(rho - flat, t.rc - up) - t.rc);
  return Math.hypot(Math.max(0, rho - t.r), Math.max(0, -up));
}
/** 쪽 하나의 깎은 길: 곧은 토막마다 두 끝과 날. 소재 윗면(top)보다 위로만 지나는 것은 뺀다 */
export class Track {
  readonly seg: number[] = [];
  readonly tool: PreparedTool[] = [];
  readonly of: number[] = [];
  /** 토막마다: 다음 토막이 꺾이거나 이어지지 않나 */
  readonly bent: boolean[] = [];
  private readonly cells = new Map<number, number[]>();
  /** 칸의 크기(가장 굵은 날의 반지름)와, 거리를 재는 한도 */
  private readonly size: number;
  readonly cap: number;
  private stamp: Int32Array;
  private ask = 0;
  constructor(side: ShapeSide, own: Int32Array, private readonly top: number, chord: number) {
    const { moves: m } = side;
    const tools = new Map(side.tools.map((t) => [t.number, t.tool]));
    const [p, q] = [[0, 0, 0], [0, 0, 0]];
    let most = 1e-6;
    for (let i = 0; i < m.count; i++) {
      const t = tools.get(m.tool[i]!);
      if (!t || m.flags[i]! & FLAG_MACHINE_EST) continue;
      eachChord(m, i, 1, chord, (ax, ay, az, bx, by, bz) => {
        if (m.back) {
          toFacePoint(m.back, ax, ay, az, p, 0);
          toFacePoint(m.back, bx, by, bz, q, 0);
          [ax, ay, az, bx, by, bz] = [p[0]!, p[1]!, p[2]!, q[0]!, q[1]!, q[2]!];
        }
        if (Math.min(az, bz) >= top) return;
        this.seg.push(ax, ay, az, bx, by, bz);
        this.tool.push(t);
        this.of.push(own[i]!);
      });
      most = Math.max(most, t.r);
    }
    this.size = most;
    this.cap = 2 * most;
    this.stamp = new Int32Array(this.tool.length);
    for (let k = 0; k < this.tool.length; k++) {
      const s = this.seg;
      const o = k * 6;
      const [ux, uy, vx, vy] = [s[o + 3]! - s[o]!, s[o + 4]! - s[o + 1]!, (s[o + 9] ?? 0) - (s[o + 6] ?? 0), (s[o + 10] ?? 0) - (s[o + 7] ?? 0)];
      const joined = s[o + 6] === s[o + 3] && s[o + 7] === s[o + 4] && s[o + 8] === s[o + 5];
      this.bent.push(!joined || !(ux * vx + uy * vy > BENT * Math.hypot(ux, uy) * Math.hypot(vx, vy)));
    }
    for (let k = 0; k < this.tool.length; k++) {
      const [ax, ay, , bx, by] = this.seg.slice(k * 6, k * 6 + 6) as [number, number, number, number, number, number];
      const [i0, i1, j0, j1] = [this.cell(Math.min(ax, bx)), this.cell(Math.max(ax, bx)), this.cell(Math.min(ay, by)), this.cell(Math.max(ay, by))];
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          // 비스듬한 긴 토막이 지나지 않는 칸은 뺀다
          if (i1 > i0 && j1 > j0) {
            const [cx, cy] = [(i + 0.5) * this.size, (j + 0.5) * this.size];
            if (Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) > 0.7072 * this.size * Math.hypot(bx - ax, by - ay)) continue;
          }
          const key = this.key(i, j);
          const l = this.cells.get(key);
          if (l) l.push(k);
          else this.cells.set(key, [k]);
        }
    }
  }
  private cell(v: number): number {
    return Math.floor(v / this.size);
  }
  private key(i: number, j: number): number {
    return (i + 2 ** 20) * 2 ** 21 + j + 2 ** 20;
  }
  /** 그 점에서 ring칸 떨어진 칸들의 토막마다 한 번씩. use가 참을 주면 그친다 */
  private around(x: number, y: number, ring: number, use: (k: number) => boolean): boolean {
    const [i, j] = [this.cell(x), this.cell(y)];
    for (let b = j - ring; b <= j + ring; b++)
      for (let a = i - ring; a <= i + ring; a += b === j - ring || b === j + ring || !ring ? 1 : 2 * ring)
        for (const k of this.cells.get(this.key(a, b)) ?? []) {
          if (this.stamp[k] === this.ask) continue;
          this.stamp[k] = this.ask;
          if (use(k)) return true;
        }
    return false;
  }
  /** (x, y)에서 깎은 겉의 높이와 그 토막. 깎지 않았으면 top */
  low(x: number, y: number): [z: number, k: number] {
    let [z, own] = [this.top, -1];
    const s = this.seg;
    this.ask++;
    for (const ring of [0, 1])
      this.around(x, y, ring, (k) => {
        const o = k * 6;
        const v = lowAt(this.tool[k]!, s[o]!, s[o + 1]!, s[o + 2]!, s[o + 3]!, s[o + 4]!, s[o + 5]!, x, y, z);
        // 같은 높이면 먼저 지나간 것(그 자리에서 물러나는 급속이 아니라 깎은 줄)
        if (v < z - 1e-9 || (v < z + 1e-9 && k < own)) [z, own] = [Math.min(v, z), k];
        return false;
      });
    return [z, own];
  }
  /** 그 점에서 이 쪽이 깎은 데까지의 거리(깎은 데면 0). cap보다 멀면 cap. floor보다 가까운 것이 드러나면 거기서 그친다 */
  far(x: number, y: number, z: number, floor = 0): number {
    let best = this.cap;
    const s = this.seg;
    this.ask++;
    const near = (k: number): boolean => {
      const o = k * 6;
      const [px, py] = [x - s[o]!, y - s[o + 1]!];
      const up = z - s[o + 2]!;
      const [dx, dy, dz] = [s[o + 3]! - s[o]!, s[o + 4]! - s[o + 1]!, s[o + 5]! - s[o + 2]!];
      const t = this.tool[k]!;
      const l2 = dx * dx + dy * dy;
      const w = l2 > 1e-18 ? Math.min(1, Math.max(0, (px * dx + py * dy) / l2)) : dz < 0 ? 1 : 0;
      const at = (q: number): number => toolGap(t, Math.sqrt((px - dx * q) ** 2 + (py - dy * q) ** 2), up - dz * q);
      const reach = best + t.r;
      if ((px - dx * w) ** 2 + (py - dy * w) ** 2 >= reach * reach) return false;
      best = Math.min(best, at(w));
      if (Math.abs(dz) > 1e-12 && l2 > 1e-18 && best > floor) {
        // 오르내리는 길: 볼록한 것을 옮긴 거리는 w에 대해 볼록하다
        let [u, v] = [0, 1];
        for (let e = 0; e < 40; e++) {
          const [p, q] = [u + (v - u) / 3, v - (v - u) / 3];
          if (at(p) <= at(q)) v = q;
          else u = p;
        }
        best = Math.min(best, at((u + v) / 2));
      }
      return best <= floor;
    };
    // ring칸까지 다 보면 그 밖의 날은 (ring − 1) × 칸보다 멀다
    for (let ring = 0; ring <= 3; ring++) if (this.around(x, y, ring, near) || best <= (ring - 1) * this.size) break;
    return best;
  }
}
/**
 * 견준 답의 자리마다 어긋난 크기와 그 줄. 큰 것부터. 더 깎은 쪽이 깎은 겉의 점에서 다른 쪽이 깎은 데까지의 거리가 가장 먼 자리를 찾는다(같은 자리에서는 낮을수록 멀다).
 * 가장 먼 데는 날이 지나간 가장자리에 있는 일이 많아 길을 따라 훑고, 거기와 자리의 안쪽에서 옮겨 가며 다듬는다.
 */
export function* placesOf({ input, own }: SwapSides, places: readonly ShapePlace[]): Generator<void, SwapPlace[]> {
  const { spec, tol } = input;
  if (!places.length) return [];
  const tracks = input.sides.map((s, k) => new Track(s, own[k]!, spec.top, tol / 6));
  yield;
  const [x1, y1] = [spec.x0 + (spec.nx - 1) * spec.dx, spec.y0 + (spec.ny - 1) * spec.dy];
  const cell = Math.max(spec.dx, spec.dy);
  const out: SwapPlace[] = [];
  let work = 0;
  for (const [n, p] of places.entries()) {
    const [cut, other] = p.more ? [tracks[1]!, tracks[0]!] : [tracks[0]!, tracks[1]!];
    const [lo, hi] = [p.min.map((v) => v - 1.5 * cell), p.max.map((v) => v + 1.5 * cell)] as [number[], number[]];
    let best = { v: -1, move: -1, at: [p.at[0], p.at[1], p.more ? p.at[3] : p.at[2]] as [number, number, number] };
    /** 그 자리의 겉에서 다른 쪽까지의 거리. 이 자리의 살이 아니면 −1. floor를 넘지 않는 것이 드러나면 그 아래의 아무 값 */
    const val = (x: number, y: number, floor = 0): number => {
      if (x < lo[0]! || x > hi[0]! || y < lo[1]! || y > hi[1]! || x < spec.x0 || x > x1 || y < spec.y0 || y > y1) return -1;
      const [z, k] = cut.low(x, y);
      if (k < 0) return -1;
      const at = Math.max(z, spec.bottom);
      // 깎이지 않은 소재의 윗면도 다른 쪽의 겉이다
      const v = Math.min(spec.top - at <= floor ? 0 : other.far(x, y, at, floor), spec.top - at) || -1;
      if (v > best.v) best = { v, move: cut.of[k]!, at: [x, y, at] };
      return v;
    };
    /** 훑은 자리와, 거기를 지나는 날의 가장자리(w에서의 자리, 이웃한 자리까지) */
    const starts: { v: number; x: number; y: number; edge?: [at: (w: number) => [number, number], w: number, by: number] }[] = [];
    // 지금까지의 가장 먼 것에 한참 못 미치는 자리는 다듬어 볼 것이 없다
    const keep = (): number => Math.max(0, best.v * 0.8);
    const start = (x: number, y: number): void => {
      const v = val(x, y);
      if (v > 0) starts.push({ v, x, y });
    };
    const along = (at: (w: number) => [number, number], w: number, by: number): void => {
      const [x, y] = at(w);
      const [floor, v] = [keep(), val(x, y, keep())];
      if (v > floor) starts.push({ v, x, y, edge: [at, w, by] });
    };
    if (n < MEASURED) {
      start(p.at[0], p.at[1]);
      // 안쪽: 이웃한 길 사이의 골이 가장 먼 일이 많다(3D 면)
      const N = 16;
      for (let a = 0; a <= N; a++) for (let b = 0; b <= N; b++) start(p.min[0] + ((p.max[0] - p.min[0]) * a) / N, p.min[1] + ((p.max[1] - p.min[1]) * b) / N);
      yield;
      const s = cut.seg;
      const on = cut.tool.flatMap((t, k) => (Math.max(s[k * 6]!, s[k * 6 + 3]!) + t.r < lo[0]! || Math.min(s[k * 6]!, s[k * 6 + 3]!) - t.r > hi[0]! || Math.max(s[k * 6 + 1]!, s[k * 6 + 4]!) + t.r < lo[1]! || Math.min(s[k * 6 + 1]!, s[k * 6 + 4]!) - t.r > hi[1]! ? [] : [k]));
      const skip = Math.max(1, Math.ceil(on.length / WALKED));
      for (let e0 = 0; e0 < on.length; e0 += skip) {
        const k = on[e0]!;
        const t = cut.tool[k]!;
        const o = k * 6;
        const [ax, ay, bx, by] = [s[o]!, s[o + 1]!, s[o + 3]!, s[o + 4]!];
        const len = Math.hypot(bx - ax, by - ay);
        const r = t.r * (1 - 1e-9);
        const steps = Math.min(48, Math.max(1, Math.ceil(len / Math.max(t.r / 2, cell))));
        if (len > 1e-9) for (const side of [1, -1]) for (let e = 0; e <= steps; e++) along((w) => ((q) => [ax + (bx - ax) * q - (side * r * (by - ay)) / len, ay + (by - ay) * q + (side * r * (bx - ax)) / len])(Math.min(1, Math.max(0, w))), e / steps, 1 / steps);
        if (cut.bent[k]) for (let e = 0; e < 16; e++) along((w) => [bx + r * Math.cos(w), by + r * Math.sin(w)], (e * Math.PI) / 8, Math.PI / 8);
        if (++work % 32 === 0) yield;
      }
      starts.sort((a, b) => b.v - a.v);
      // 서로 떨어진 몇 자리에서 다듬는다
      const from: typeof starts = [];
      const [apart, room] = [Math.max(cell, tracks[0]!.cap / 8), [6, 6]];
      for (const q of starts) {
        const k = q.edge ? 0 : 1;
        if (!room[k] || !from.every((w) => !w.edge !== !q.edge || Math.hypot(w.x - q.x, w.y - q.y) > apart)) continue;
        room[k]!--;
        from.push(q);
      }
      for (const { v: v0, x: x0, y: y0, edge } of from) {
        let [v, x, y] = [v0, x0, y0];
        if (edge) {
          const [at, w, by] = edge;
          let [lo1, hi1] = [w - by, w + by];
          for (let e = 0; e < 40; e++) {
            const [p1, p2] = [lo1 + (hi1 - lo1) / 3, hi1 - (hi1 - lo1) / 3];
            if (val(...at(p1)) < val(...at(p2))) lo1 = p1;
            else hi1 = p2;
          }
          const [ex, ey] = at((lo1 + hi1) / 2);
          const got = val(ex, ey);
          if (got > v) [v, x, y] = [got, ex, ey];
        }
        for (let step = Math.max(cell, tracks[0]!.cap / 8); step > 5e-7 * tracks[0]!.cap; ) {
          let moved = false;
          for (let e = 0; e < 16 && !moved; e++) {
            const [px, py] = [x + step * Math.cos((e * Math.PI) / 8), y + step * Math.sin((e * Math.PI) / 8)];
            const w = val(px, py, v);
            if (w > v * (1 + 1e-12)) [v, x, y, moved] = [w, px, py, true];
          }
          if (!moved) step /= 2;
        }
        yield;
      }
    }
    const gap = best.v > 0 && best.v < other.cap * 0.999 ? best.v : p.depth;
    out.push({ more: p.more, gap, high: p.depth, volume: p.volume, at: best.at, move: best.move });
    yield;
  }
  return out.sort((a, b) => b.gap - a.gap);
}

// ───────────────────────── 회전수와 이송 ─────────────────────────

/** 이 공구로 깎는 조건 하나. feed = 적힌 F(rev면 회전당) */
export interface SwapCond {
  spin: number;
  feed: number;
  rev: boolean;
  /** 깎는 이송으로 간 길이와 처음 이동 */
  len: number;
  move: number;
  /** 새 회전수와 이송(모르면 null) */
  spin2: number | null;
  feed2: number | null;
  /** 주축의 한도에 걸렸다 */
  capped: boolean;
}
type CondPath = Path & { feed: ArrayLike<number>; spindle: ArrayLike<number> };
/** 새 회전수: 절삭 속도를 지키고, 주축의 한도를 넘지 않는다 */
function spinFor(spin: number, was: number, now: number, most: number | null): { spin: number; capped: boolean } {
  const v = Math.abs(was - now) < 1e-9 ? spin : Math.round((spin * was) / now);
  return most !== null && v > most ? { spin: most, capped: true } : { spin: v, capped: false };
}
/** 공구가 쓰는 회전수와 이송의 짝마다. most = 주축의 한도 */
export function condsOf(m: CondPath, was: WasTool, now: { dia: number; teeth: number | null }, most: number | null, inch: boolean, lengthOf: (i: number) => number): SwapCond[] {
  const by = new Map<string, SwapCond>();
  for (let i = 0; i < m.count; i++) {
    if (m.tool[i] !== was.number || m.kind[i] === MOVE_RAPID || m.flags[i]! & (FLAG_MACHINE_EST | FLAG_INVERSE_TIME) || !(m.feed[i]! > 0)) continue;
    const rev = !!(m.flags[i]! & FLAG_PER_REV);
    const spin = Math.abs(m.spindle[i]!);
    const key = `${spin} ${m.feed[i]} ${rev}`;
    let c = by.get(key);
    if (!c) by.set(key, (c = { spin, feed: m.feed[i]!, rev, len: 0, move: i, spin2: null, feed2: null, capped: false }));
    c.len += lengthOf(i);
  }
  const teeth = was.family === 'mill' || was.family === 'cone' || was.family === 'thread' ? (was.teeth && now.teeth ? now.teeth / was.teeth : null) : 1;
  for (const c of by.values()) {
    if (!c.spin) continue;
    // V날은 깎는 데의 지름이 공구의 굵기와 상관없다
    const s = spinFor(c.spin, was.tool.diameter, was.family === 'cone' ? was.tool.diameter : now.dia, most);
    [c.spin2, c.capped] = [s.spin, s.capped];
    if (teeth === null) continue;
    const feed = c.feed * teeth * (c.rev ? 1 : s.spin / c.spin);
    c.feed2 = Math.abs(feed - c.feed) < 1e-6 * c.feed ? c.feed : was.family === 'tap' ? feed : c.rev ? Math.floor(feed * 1e4 + 1e-2) / 1e4 : roundDown(feed, null, inch);
  }
  return [...by.values()].sort((a, b) => b.len - a.len);
}

// ───────────────────────── 답 ─────────────────────────

/** 잰 것 */
export interface SwapFacts {
  places: SwapPlace[];
  /** 필요한 날 길이와 홀더 밖 길이(문서의 단위). 재지 못했으면 null, 그때는 이만큼이면 넉넉한 길이(most) */
  need: { flute: number | null; reach: number | null; most: number | null };
  dials: Dial[];
  /** 보정 값을 모르는 구간의 줄, 옮긴 길에서 알람이 날 만한 자리의 글, 깎아 보지 않은 이동의 수 */
  lost: number;
  warnings: string[];
  /** 윤곽 안에서 더 파이는 안쪽 귀(prepareSwap의 sides.corners를 잰 것) */
  corners: SwapPlace[];
  unseen: number;
  /** 음수의 보정을 넣은 공구 중심의 길에서, 기계에 따라 안쪽 귀를 더 팔 수 있는 거리 */
  miter: number;
}
export type SwapState = 'ok' | 'change' | 'no' | 'ask';
type SwapCode =
  | 'family' | 'hole' | 'pitch' | 'more' | 'less' | 'short' | 'reach' | 'alarm'
  | 'dial' | 'depth' | 'speed'
  | 'inside' | 'floor'
  | 'wasDia' | 'wasKind' | 'wasAngle' | 'wasTeeth' | 'wasPitch' | 'dia' | 'corner' | 'angle' | 'teeth' | 'pitchOwn' | 'flute' | 'holder' | 'comp' | 'miter' | 'unseen' | 'thread' | 'spin';
/** 답의 까닭 하나와 그 값들(문서의 단위) */
export interface SwapSay {
  code: SwapCode;
  v: readonly number[];
}
export interface SwapAnswer {
  state: SwapState;
  /** 쓸 수 없는 까닭 · 바꿀 값 · 모르는 것 · 도면에서 확인할 것 */
  no: SwapSay[];
  change: SwapSay[];
  ask: SwapSay[];
  note: SwapSay[];
}
const HOLES = new Set<Family>(['drill', 'tap', 'ream', 'bore']);
/** 지름이 같다고 볼 차이(mm). 재연마한 드릴은 이보다 가늘다 */
const SAME = 0.002;
/** 깎아 보지 않고도 아는 것: 갈래 · 지름 · 피치 · 끝각 · 넣지 않은 값 */
export function firstLook(was: WasTool, own: OwnTool, inch: boolean): SwapAnswer & { carve: boolean } {
  const out: SwapAnswer & { carve: boolean } = { state: 'ok', no: [], change: [], ask: [], note: [], carve: false };
  const unit = inch ? 25.4 : 1;
  const say = (to: SwapSay[], code: SwapCode, ...v: number[]): void => void to.push({ code, v });
  const fam = ownFamily(own.kind);
  if (was.family === 'thread') say(out.ask, 'thread');
  else if (fam !== was.family) say(out.no, 'family');
  else {
    if (!was.sure.dia) say(out.ask, 'wasDia');
    if (!own.dia) say(out.ask, 'dia');
    const known = was.sure.dia && !!own.dia;
    const d0 = was.tool.diameter * unit;
    if (HOLES.has(was.family)) {
      if (known && Math.abs(d0 - own.dia!) > SAME) say(out.no, 'hole', d0 / unit, own.dia! / unit);
      if (was.family === 'tap') {
        if (!was.pitch) say(out.ask, 'wasPitch');
        if (!own.pitch) say(out.ask, 'pitchOwn');
        if (was.pitch && own.pitch && Math.abs(was.pitch - own.pitch) > 0.002) say(out.no, 'pitch', was.pitch, own.pitch);
      }
    }
    if (was.family === 'drill' || was.family === 'cone') {
      if (!was.sure.angle) say(out.ask, 'wasAngle', was.tool.angle);
      if (!own.angle) say(out.ask, 'angle');
      // 같은 온 지름의 깊이: 끝의 원뿔이 길어진 만큼 더 내려간다
      if (was.family === 'drill' && known && own.angle && Math.abs(own.angle - was.tool.angle) > 1e-9) say(out.change, 'depth', tipOf(own.dia! / unit, own.angle) - tipOf(own.dia! / unit, was.tool.angle), was.tool.angle, own.angle);
    }
    if (was.family === 'mill') {
      if (!was.sure.kind) say(out.ask, 'wasKind');
      if (own.kind === 'bull' && !own.corner) say(out.ask, 'corner');
    }
    if (was.family === 'mill' || was.family === 'cone') {
      if (!was.teeth) say(out.ask, 'wasTeeth');
      if (!own.teeth) say(out.ask, 'teeth');
    }
    out.carve = known && !out.no.length && (own.kind !== 'bull' || !!own.corner) && (was.family !== 'cone' || !!own.angle);
  }
  return settle(out);
}
/** 바닥 귀의 반지름: 볼이면 공구의 반지름 */
const roundOf = (t: SimTool): number => (t.kind === 'ball' ? t.diameter / 2 : t.kind === 'bull' ? Math.min(t.corner, t.diameter / 2) : 0);
/** 드릴 끝에서 온 지름까지의 높이 */
export const tipOf = (dia: number, angle: number): number => dia / 2 / Math.tan((Math.min(179, Math.max(1, angle)) * Math.PI) / 360);
function settle<T extends SwapAnswer>(a: T): T {
  a.state = a.no.length ? 'no' : a.ask.length ? 'ask' : a.change.length ? 'change' : 'ok';
  return a;
}
/** 깎아 본 것까지 넣은 답 */
export function judgeSwap(was: WasTool, own: OwnTool, f: SwapFacts, conds: readonly SwapCond[], inch: boolean): SwapAnswer {
  const { carve: _, ...out } = firstLook(was, own, inch);
  const say = (to: SwapSay[], code: SwapCode, ...v: number[]): void => void to.push({ code, v });
  const unit = inch ? 25.4 : 1;
  // 구멍을 뚫는 공구는 지름과 끝각으로 답했다
  if (!HOLES.has(was.family)) {
    // 옮기는 거리를 모르는 길이 있으면 두 모양을 다 믿을 수 없다: 그 길이 걷어 낼 데까지 살이 남는다고 한다
    if (f.lost < 0) for (const more of [true, false]) {
      const l = f.places.filter((p) => p.more === more);
      if (l.length) say(out.no, more ? 'more' : 'less', l[0]!.gap, l.length);
    }
    if (f.lost < 0 && f.corners.length) say(out.note, 'inside', f.corners.length, was.tool.diameter / 2, simOf(own, inch).diameter / 2, f.corners[0]!.gap);
    const [r0, r1] = [was.tool, simOf(own, inch)].map(roundOf) as [number, number];
    if (f.lost < 0 && f.places.length && Math.abs(r0 - r1) > 0.0127 / unit) say(out.note, 'floor', r0, r1);
    if (f.lost >= 0) say(out.ask, 'comp', f.lost);
    if (f.miter > 0.0127 / unit) say(out.ask, 'miter', f.miter);
    if (f.lost < 0 && f.warnings.length) say(out.no, 'alarm', f.warnings.length);
    if (f.dials.some((d) => Math.abs(d.to - d.from) > 1e-9)) say(out.change, 'dial');
  }
  const eps = 0.005 / unit;
  // 641차: 끝각이 달라 더 깊게 뚫으면 그만큼 더 길어야 한다
  const more = Math.max(0, out.change.find((x) => x.code === 'depth')?.v[0] ?? 0);
  const [flute, reach, most] = [f.need.flute, f.need.reach, f.need.most].map((v) => (v === null ? null : v + more)) as [number | null, number | null, number | null];
  const [has, gauge] = [own.flute ? own.flute / unit : null, own.reach ? own.reach / unit : null];
  const need = flute ?? most;
  if (has === null) say(out.ask, 'flute', ...(need === null ? [] : [need]));
  else if (flute !== null ? has < flute - eps : most === null || has < most - eps) say(flute !== null ? out.no : out.ask, flute !== null ? 'short' : 'flute', ...(need === null ? [] : [need, has]));
  const far = reach ?? most;
  if (gauge === null) say(out.ask, 'holder', ...(far === null ? [] : [far]));
  else if (reach !== null ? gauge < reach - eps : most === null || gauge < most - eps) say(reach !== null ? out.no : out.ask, reach !== null ? 'reach' : 'holder', ...(far === null ? [] : [far, gauge]));
  if (f.unseen) say(out.ask, 'unseen', f.unseen);
  if (conds.some((c) => c.spin2 === null)) say(out.ask, 'spin');
  if (conds.some((c) => (c.spin2 !== null && c.spin2 !== c.spin) || (c.feed2 !== null && Math.abs(c.feed2 - c.feed) > 1e-6 * c.feed))) say(out.change, 'speed');
  return settle(out);
}
/** 되는 것부터 */
export const SWAP_ORDER: Record<SwapState, number> = { ok: 0, change: 1, ask: 2, no: 3 };
