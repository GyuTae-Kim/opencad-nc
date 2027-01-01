/**
 * 621차: 밀링의 깎기가 반경 보정(G41 · G42 · RL · RR)으로 옮긴 길을 깎게 한다 — 구간마다 얼마를 옮길지 정하고(compPlan), 옮긴 길을 이동 목록으로 짓고(viaOf),
 * 워커의 요청과 답의 이동 번호를 그 목록과 프로그램 사이에서 바꾼다(widen · narrow). 길의 셈은 3D의 「보정 경로」 · 이동 범위와 같은 comp.ts다.
 *
 * 옮긴 이동 하나는 조각이 여럿이다(바깥 귀를 도는 원호). 깎기의 셈들(높이 지도 · 깎는 양 · 허공 · 얇은 벽 · 고정구 · 모든 면)은 이동의 두 끝과 원호를 저마다 읽으므로,
 * 셈을 하나씩 고치는 대신 조각마다 이동 하나인 목록을 만들어 준다. 화면은 프로그램의 이동 번호만 안다. 보정이 없거나 옮기지 않는 프로그램은 목록을 만들지 않는다(셈도 값도 전과 같다).
 *
 * **얼마를 옮기나**: 기계의 보정 값(D)은 대개 파일에 없다. 공구 주석의 지름은 공구의 지름이지 D가 아니다: 도면의 윤곽을 적은 프로그램이면 D가 공구 반지름이고,
 * CAM이 이미 옮겨 둔 공구 중심의 길이면 D는 0이나 마모 값뿐이라 또 옮기면 두 번 옮긴다. 차례로 본다:
 *
 * 1. 프로그램이 값을 적었다(G10 · $TC_DP6 · TOOL DEF R · D0): 그 값
 * 2. 사용자가 이 문서에서 골랐다: 윤곽이면 깎는 공구의 반지름, 공구 중심의 길이면 적힌 길
 * 3. 기계에 넣은 보정 값이 있다(이동 범위의 칸 — 620차): 그 값(0이면 적힌 길)
 * 4. Heidenhain: 공구 표의 반지름은 늘 공구의 반지름이다(포켓 사이클도 그 값을 쓴다): 윤곽
 * 5. 길의 꼴이 말해 준다(evidence): 바깥 원호가 공구 반지름보다 작으면 공구 중심의 길일 수 없고(부품의 귀 + 공구 반지름보다 작을 수 없음), 안쪽 원호가 공구 반지름보다 작으면 옮길 수 없다
 * 6. 나머지는 모른다: 적힌 길로 깎고 묻는다
 *
 * 일의 양: 이동 수 + 옮긴 길의 조각 수.
 */
import { ncCompPath } from '../comp';
import { FLAG_CYCLE, FLAG_INVERSE_TIME, FLAG_START_EST, MOVE_ARC, MOVE_DRILL, MOVE_FEED, MOVE_RAPID, PLANE_AXES, type NcBentArcs, type NcCompRun, type NcDialect, type NcFaces, type NcProgram } from '../model';
import type { SimMoves, SimPosition } from './engine';
import type { FixtureInput } from './fixture';
import { lengthOf, type LoadInput, type SimLoad } from './load';
import type { SimHits, SimInitRequest, SimOthers, SimRequest, SimResponse, SimUpdate, SimWholeRequest } from './protocol';
import type { SimToolKind } from './tool';

/** 사용자가 고른 것: 적힌 길이 도면의 윤곽인가, 이미 옮겨 둔 공구 중심의 길인가 */
export type CompAs = 'outline' | 'center';
/** 얼마를 옮길지 정한 까닭. ask = 모름, cone = 끝이 뾰족한 공구라 어느 높이의 반지름인지 모름 */
export type CompWhy = 'given' | 'machine' | 'chosen' | 'table' | 'convex' | 'concave' | 'cone' | 'ask';
/** 보정 구간 하나 */
export interface CompStep {
  run: NcCompRun;
  tool: number;
  /** 옮긴 반지름(적힌 길이면 0) */
  radius: number;
  why: CompWhy;
}
export interface CompPlan {
  steps: CompStep[];
  /** 길의 꼴에서 찾은 줄(없으면 -1): 공구 반지름보다 작은 바깥 원호, 안쪽 원호 */
  convex: number;
  concave: number;
}
/** 셈에 드는 것(NcPayload의 일부) */
interface CompSource {
  dialect: NcDialect;
  moves: { count: number; kind: Uint8Array; points: Float64Array; line: ArrayLike<number>; tool: Int32Array; flags: Uint16Array; arc: Int32Array };
  arcs: { center: Float64Array; plane: Uint8Array; sweep: Float64Array };
  compRuns?: readonly NcCompRun[];
  bentArcs?: NcBentArcs;
}
interface CompFacts {
  /** 깎는 공구. sure = 지름을 파일이나 사용자가 정했다 */
  tool(n: number): { radius: number; kind: SimToolKind; sure: boolean };
  /** 기계에 넣은 보정 값(반지름, 문서의 단위). 없으면 null */
  machine(slot: string): number | null;
  as: CompAs | null;
}

/** 원호가 공구보다 이만큼은 작아야 말해 준 것으로 본다(적은 자리의 반올림과 마모) */
const CLEAR = 0.98;

/** 구간에서 구멍 사이클의 블록을 뺀다: 고정 사이클 동안에는 반경 보정이 듣지 않는다 */
function withoutHoles({ moves: m }: CompSource, run: NcCompRun): NcCompRun[] {
  const out: NcCompRun[] = [];
  let first = run.first;
  const end = Math.min(run.end, m.count);
  for (let i = first; i < end; ) {
    if (!(m.flags[i]! & FLAG_CYCLE)) {
      i++;
      continue;
    }
    let j = i;
    let [hole, cut] = [false, false];
    for (; j < end && m.line[j] === m.line[i] && m.flags[j]! & FLAG_CYCLE; j++) {
      hole ||= m.kind[j] === MOVE_DRILL;
      cut ||= m.kind[j] === MOVE_FEED || m.kind[j] === MOVE_ARC;
    }
    if (hole && !cut) {
      if (i > first) out.push({ ...run, first, end: i });
      first = j;
    }
    i = j;
  }
  if (first === run.first) return [run];
  if (first < end) out.push({ ...run, first, end: run.end });
  return out;
}

/** 보정 쪽이 안쪽인 원호(1) · 바깥쪽인 원호(-1) */
const bend = (run: NcCompRun, sweep: number): number => ((run.side === 1) !== !!run.mirror ? 1 : -1) * Math.sign(sweep);

export function compPlan(p: CompSource, f: CompFacts): CompPlan {
  const m = p.moves;
  const plan: CompPlan = { steps: [], convex: -1, concave: -1 };
  const open: CompStep[] = [];
  for (const whole of p.compRuns ?? [])
    for (const run of withoutHoles(p, whole)) {
      const step: CompStep = { run, tool: m.tool[run.first] ?? -1, radius: 0, why: 'given' };
      plan.steps.push(step);
      const own = run.slot === undefined || f.as ? null : f.machine(run.slot);
      if (own !== null) [step.radius, step.why] = [own + (run.delta ?? 0), 'machine'];
      else if (!run.noted && Number.isFinite(run.radius)) step.radius = run.radius;
      else open.push(step);
    }
  if (!open.length) return plan;
  // ── 길의 꼴 ──
  for (const { run, tool } of open) {
    const t = f.tool(tool);
    if (run.frame || !t.sure || (t.kind !== 'flat' && t.kind !== 'bull')) continue;
    const [u, v] = PLANE_AXES[run.plane]!;
    // 들어가는 이동(처음 것)은 옮기지 않은 자리에서 온다
    for (let i = run.first + 1; i < Math.min(run.end, m.count); i++) {
      const a = m.arc[i]!;
      if (m.kind[i] !== MOVE_ARC || a < 0 || p.arcs.plane[a] !== run.plane) continue;
      const r = Math.hypot(m.points[i * 3 + u]! - p.arcs.center[a * 3 + u]!, m.points[i * 3 + v]! - p.arcs.center[a * 3 + v]!);
      if (r >= CLEAR * t.radius) continue;
      if (bend(run, p.arcs.sweep[a]!) > 0) plan.concave = plan.concave < 0 ? m.line[i]! : plan.concave;
      else plan.convex = plan.convex < 0 ? m.line[i]! : plan.convex;
    }
  }
  // 둘이 어긋나면 모른다
  const says = plan.convex >= 0 === plan.concave >= 0 ? null : plan.convex >= 0 ? 'convex' : 'concave';
  for (const step of open) {
    const t = f.tool(step.tool);
    const cone = t.kind === 'drill';
    step.why = f.as ? 'chosen' : p.dialect === 'heidenhain' ? 'table' : cone ? 'cone' : (says ?? 'ask');
    if (cone && f.as !== 'center') step.why = 'cone';
    else if (f.as === 'outline' || step.why === 'table' || step.why === 'convex') step.radius = t.radius + (step.run.delta ?? 0);
  }
  return plan;
}

/** 옮긴 길의 이동 목록. of = 목록의 이동 → 프로그램의 이동, at = 프로그램의 이동 → 목록에서 첫 이동(이동 수 + 1개), from = 프로그램의 이동을 얼마나 간 데서 시작하나(0 ~ 1) */
export interface CompVia {
  of: Int32Array;
  at: Int32Array;
  from: Float64Array;
  kind: Uint8Array;
  points: Float64Array;
  arc: Int32Array;
  arcCenter: Float64Array;
  arcPlane: Uint8Array;
  arcSweep: Float64Array;
  /** 622차: 조각마다 적힌 이송의 몇 배로 가나(이송을 공구 중심이 아니라 윤곽에 맞추는 컨트롤러의 원호). 모두 1이면 두지 않는다 */
  rate?: Float32Array;
}

/**
 * 622차: 반지름이 r인 윤곽의 원호를 공구 중심이 반지름 c로 돌 때 이송이 몇 배가 되나.
 * Sinumerik은 처음부터 윤곽에 맞춘다(CFC — 「이 기능이 기본값」), CFIN은 안쪽만, CFTCP는 공구 중심에. Haas는 안쪽 원호에서만 줄인다(설정 44가 그 한계인데 값은 기계에 있다).
 * 셋 다 검색 요지만 본 것이다. Fanuc · LinuxCNC · Heidenhain(M109를 켜지 않은 때)은 공구 중심의 이송으로 본다
 */
type Rate = (r: number, c: number) => number;
function rateOf({ dialect }: CompSource, source: string): Rate | null {
  const inner: Rate = (r, c) => (c < r ? c / r : 1);
  if (dialect === 'haas') return inner;
  if (dialect !== 'siemens' || /^[^;\n]*\bCFTCP\b/im.test(source)) return null;
  return /^[^;\n]*\bCFIN\b/im.test(source) ? inner : (r, c) => c / r;
}

/** 급속은 원호로 돌지 않는다: 귀를 도는 데를 이 각마다의 곧은 급속으로 */
const TURN = Math.PI / 12;

/** 옮긴 길. 옮기는 구간이 없으면 null. warnings = 옮길 수 없는 자리들(요소가 공구보다 짧음 등) */
export function viaOf(p: CompSource, plan: CompPlan, lineText?: (line: number) => string, source = ''): { via: CompVia; warnings: string[] } | null {
  // 값이 0이라고 아는 구간도 옮기는 구간에 이어지면 함께 준다: 보정 중에 D만 바꾸면 비스듬히 옮겨 간다(comp.ts)
  const [all, near] = [plan.steps, (a?: CompStep, b?: CompStep): boolean => !!a && !!b && a.run.end === b.run.first];
  const steps = all.filter((s, k) => s.radius || ((s.why === 'given' || s.why === 'machine') && ((near(all[k - 1], s) && all[k - 1]!.radius) || (near(s, all[k + 1]) && all[k + 1]!.radius))));
  if (!steps.some((s) => s.radius)) return null;
  const m = p.moves;
  const path = ncCompPath({ ...p, compRuns: steps.map((s) => ({ ...s.run, radius: s.radius })) } as unknown as NcProgram, lineText ? { lineText } : {});
  /** 옮긴 구간의 이동: 조각이 없으면 옮긴 뒤 길이가 0이 된 것이다 */
  const on = new Uint8Array(m.count);
  for (const r of path.runs) if (r.computed) on.fill(1, r.first, Math.min(r.end, m.count));
  const of: number[] = [];
  const at = new Int32Array(m.count + 1);
  const kind: number[] = [];
  const ends: number[] = [m.points[0]!, m.points[1]!, m.points[2]!];
  const arc: number[] = [];
  const made = { center: [] as number[], plane: [] as number[], sweep: [] as number[] };
  const base = p.arcs.plane.length;
  const rates: number[] = [];
  const rate = rateOf(p, source);
  const push = (i: number, k: number, a: number, x: number, y: number, z: number): void => {
    of.push(i);
    kind.push(k);
    arc.push(a);
    ends.push(x, y, z);
  };
  let q = 0;
  for (let i = 0; i < m.count; i++) {
    at[i] = of.length;
    if (path.move[q] !== i || q >= path.count) {
      if (!on[i]) push(i, m.kind[i]!, m.arc[i]!, m.points[i * 3 + 3]!, m.points[i * 3 + 4]!, m.points[i * 3 + 5]!);
      continue;
    }
    for (; q < path.count && path.move[q] === i; q++) {
      const o = q * 6 + 3;
      const [x, y, z] = [path.points[o]!, path.points[o + 1]!, path.points[o + 2]!];
      if (!path.kind[q]) push(i, m.kind[i] === MOVE_ARC ? MOVE_FEED : m.kind[i]!, -1, x, y, z);
      else if (m.kind[i] === MOVE_RAPID) chords(path, q, (a, b, c) => push(i, MOVE_RAPID, -1, a, b, c));
      else {
        push(i, MOVE_ARC, base + made.plane.length, x, y, z);
        made.center.push(path.center[q * 3]!, path.center[q * 3 + 1]!, path.center[q * 3 + 2]!);
        made.plane.push(path.plane[q]!);
        made.sweep.push(path.sweep[q]!);
        const g = m.arc[i]!;
        if (!rate || m.kind[i] !== MOVE_ARC || g < 0 || p.arcs.plane[g] !== path.plane[q]) continue;
        // 같은 중심이면 윤곽의 원호를 옮긴 것이고, 아니면 귀를 도는 것이다
        const [u, v] = PLANE_AXES[path.plane[q]!]!;
        const from = (x: number, y: number): number => Math.hypot(x - p.arcs.center[g * 3 + u]!, y - p.arcs.center[g * 3 + v]!);
        const [r, c] = [from(m.points[i * 3 + u]!, m.points[i * 3 + v]!), from(path.points[q * 6 + u]!, path.points[q * 6 + v]!)];
        if (r > 0 && c > 0 && from(path.center[q * 3 + u]!, path.center[q * 3 + v]!) < 1e-6 * r) rates[of.length - 1] = rate(r, c);
      }
    }
  }
  at[m.count] = of.length;
  const join = <T extends Float64Array | Uint8Array>(a: T, more: number[]): T => {
    const out = new (a.constructor as new (n: number) => T)(a.length + more.length);
    out.set(a);
    out.set(more, a.length);
    return out;
  };
  const via: CompVia = { of: Int32Array.from(of), at, from: new Float64Array(of.length), kind: Uint8Array.from(kind), points: Float64Array.from(ends), arc: Int32Array.from(arc), arcCenter: join(p.arcs.center, made.center), arcPlane: join(p.arcs.plane, made.plane), arcSweep: join(p.arcs.sweep, made.sweep) };
  if (rates.length) via.rate = Float32Array.from(of, (_, k) => rates[k] ?? 1);
  for (let i = 0; i < m.count; i++) {
    if (at[i + 1]! - at[i]! < 2) continue;
    let all = 0;
    for (let k = at[i]!; k < at[i + 1]!; k++) {
      via.from[k] = all;
      all += lengthOf(via, k);
    }
    for (let k = at[i]!; k < at[i + 1]!; k++) via.from[k] = all > 0 ? via.from[k]! / all : 0;
  }
  return { via, warnings: path.warnings };
}

/** 보정 경로의 호 q를 TURN마다의 곧은 토막으로 */
function chords(c: ReturnType<typeof ncCompPath>, q: number, put: (x: number, y: number, z: number) => void): void {
  const sweep = c.sweep[q]!;
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / TURN - 1e-9));
  const [u, v, w] = PLANE_AXES[c.plane[q]!]!;
  const s = (k: number): number => c.points[q * 6 + k]!;
  const [cu, cv] = [c.center[q * 3 + u]!, c.center[q * 3 + v!]!];
  const r = Math.hypot(s(u) - cu, s(v) - cv);
  const a = Math.atan2(s(v) - cv, s(u) - cu);
  for (let k = 1; k < n; k++) {
    const g = a + (sweep * k) / n;
    const p = [0, 0, 0];
    p[u] = cu + r * Math.cos(g);
    p[v!] = cv + r * Math.sin(g);
    p[w] = s(w) + ((s(3 + w) - s(w)) * k) / n;
    put(p[0]!, p[1]!, p[2]!);
  }
  put(s(3), s(4), s(5));
}

// ───────────────────────── 이동 번호 바꾸기 ─────────────────────────

/** 프로그램의 자리 → 목록의 자리 */
export function toVia(v: CompVia, p: SimPosition): SimPosition {
  const count = v.at.length - 1;
  if (p.move >= count) return { move: v.of.length, frac: 0 };
  const [lo, hi] = [v.at[p.move]!, v.at[p.move + 1]!];
  let k = lo;
  while (k + 1 < hi && v.from[k + 1]! <= p.frac) k++;
  if (k >= hi) return { move: lo, frac: 0 };
  const [a, b] = [v.from[k]!, k + 1 < hi ? v.from[k + 1]! : 1];
  return { move: k, frac: b > a ? (p.frac - a) / (b - a) : p.frac };
}
/** 목록의 자리 → 프로그램의 자리 */
export function fromVia(v: CompVia, p: SimPosition): SimPosition {
  if (p.move >= v.of.length) return { move: v.at.length - 1, frac: 0 };
  const i = v.of[p.move]!;
  const [a, b] = [v.from[p.move]!, p.move + 1 < v.at[i + 1]! ? v.from[p.move + 1]! : 1];
  return { move: i, frac: a + (b - a) * p.frac };
}
/** 프로그램의 자리에서 공구의 끝 */
export function viaPoint(v: CompVia, p: SimPosition): [number, number, number] {
  const { move: k, frac } = toVia(v, p);
  const at = (i: number): number => v.points[i]!;
  if (k >= v.of.length) return [at(k * 3), at(k * 3 + 1), at(k * 3 + 2)];
  const out = [0, 1, 2].map((a) => at(k * 3 + a) + (at(k * 3 + 3 + a) - at(k * 3 + a)) * frac) as [number, number, number];
  const a = v.arc[k]!;
  if (v.kind[k] !== MOVE_ARC || a < 0) return out;
  const [u, w] = PLANE_AXES[v.arcPlane[a]!]!;
  const [cu, cw] = [v.arcCenter[a * 3 + u]!, v.arcCenter[a * 3 + w]!];
  const g = Math.atan2(at(k * 3 + w) - cw, at(k * 3 + u) - cu) + v.arcSweep[a]! * frac;
  const r = (i: number): number => Math.hypot(at(i * 3 + u) - cu, at(i * 3 + w) - cw);
  const far = r(k) + (r(k + 1) - r(k)) * frac;
  out[u] = cu + far * Math.cos(g);
  out[w] = cw + far * Math.sin(g);
  return out;
}

const pick = <T extends Int32Array | Uint8Array | Uint16Array | Float32Array>(a: ArrayLike<number>, v: CompVia, make: new (n: number) => T): T => {
  const out = new make(v.of.length);
  for (let k = 0; k < out.length; k++) out[k] = a[v.of[k]!]!;
  return out;
};
/** 이동마다의 표시. 출발점을 모르는 것은 첫 조각뿐이다 */
function flagsOf(flags: ArrayLike<number>, v: CompVia): Uint16Array {
  const out = pick(flags, v, Uint16Array);
  for (let k = 1; k < out.length; k++) if (v.of[k] === v.of[k - 1]) out[k]! &= ~FLAG_START_EST;
  return out;
}

export function widenMoves(m: SimMoves, v: CompVia): SimMoves {
  return {
    ...m,
    count: v.of.length,
    kind: v.kind,
    points: v.points,
    tool: pick(m.tool, v, Int32Array),
    flags: flagsOf(m.flags, v),
    arc: v.arc,
    arcCenter: v.arcCenter,
    arcPlane: v.arcPlane,
    arcSweep: v.arcSweep,
    ...(m.doubt === undefined ? {} : { doubt: m.doubt < v.at.length ? v.at[m.doubt]! : Infinity }),
  };
}
export const widenFaces = (f: NcFaces, v: CompVia): NcFaces => ({ ...f, move: f.move.map((i) => v.at[Math.min(i, v.at.length - 1)]!) });

function widenLoad(l: LoadInput, was: SimMoves, v: CompVia): LoadInput {
  const speed = pick(l.speed, v, Float32Array);
  if (v.rate) for (let k = 0; k < speed.length; k++) speed[k]! *= v.rate[k]!;
  // 역시간(G93)은 블록에 걸리는 시간이 정해져 있어, 옮긴 길이 길면 그만큼 빠르게 간다
  for (let i = 0; i < was.count; i++) {
    if (!(was.flags[i]! & FLAG_INVERSE_TIME)) continue;
    let all = 0;
    for (let k = v.at[i]!; k < v.at[i + 1]!; k++) all += lengthOf(v, k);
    const written = lengthOf(was, i);
    if (all > 0 && written > 0) for (let k = v.at[i]!; k < v.at[i + 1]!; k++) speed[k]! *= all / written;
  }
  return {
    ...l,
    speed,
    marks: l.marks.map((x) => {
      const p = toVia(v, { move: Math.floor(x), frac: x - Math.floor(x) });
      return p.move + p.frac;
    }),
    ...(l.stages ? { stages: l.stages.map((x, k) => (k % 3 ? x : v.at[Math.min(x, v.at.length - 1)]!)) } : {}),
    ...(l.spindle ? { spindle: pick(l.spindle, v, Float32Array) } : {}),
  };
}

export const widenOthers = (o: SimOthers, v: CompVia): SimOthers => ({ ...o, faces: widenFaces(o.faces, v), flags: flagsOf(o.flags, v), first: o.first < v.at.length ? v.at[o.first]! : o.first });
const widenLoads = (r: { moves: SimMoves; load?: LoadInput }, v: CompVia): { load?: LoadInput } => (r.load ? { load: widenLoad(r.load, r.moves, v) } : {});
/** 화면이 프로그램의 이동 번호로 적은 요청 → 옮긴 길의 요청 */
export function widen(r: SimRequest, v: CompVia): SimRequest {
  if (r.type === 'target') return { ...r, target: toVia(v, r.target) };
  if (r.type === 'init') {
    const o = r.others;
    return { ...r, moves: widenMoves(r.moves, v), target: toVia(v, r.target), ...widenLoads(r, v), ...(o ? { others: widenOthers(o, v) } : {}) } satisfies SimInitRequest;
  }
  if (r.type === 'whole') return { ...r, moves: widenMoves(r.moves, v), faces: widenFaces(r.faces, v), ...widenLoads(r, v) } satisfies SimWholeRequest;
  if (r.type === 'fixture') return { ...r, moves: widenMoves(r.moves, v), line: pick(r.line, v, Int32Array), faces: r.faces && widenFaces(r.faces, v) } satisfies FixtureInput & { type: 'fixture'; gen: number };
  return r;
}

/** 급속이 걷어 낸 이동들: 한 이동의 조각들은 가장 깊은 것 하나로 */
function narrowEvents(move: ArrayLike<number>, depth: ArrayLike<number>, v: CompVia): { move: Int32Array; depth: Float64Array } {
  const out: { move: number[]; depth: number[] } = { move: [], depth: [] };
  for (let i = 0; i < move.length; i++) {
    // 646차: -1 = 첫 이동 앞의 급속
    const k = move[i]! < 0 ? -1 : v.of[move[i]!]!;
    const last = out.move.length - 1;
    if (out.move[last] === k) out.depth[last] = Math.max(out.depth[last]!, depth[i]!);
    else {
      out.move.push(k);
      out.depth.push(depth[i]!);
    }
  }
  return { move: Int32Array.from(out.move), depth: Float64Array.from(out.depth) };
}
function narrowHits(h: SimHits, v: CompVia): SimHits {
  const rows: number[] = [];
  for (let i = 0; i < h.move.length; i++) {
    // 한 이동에서 자루와 홀더가 하나씩: 앞의 조각들에서 이미 닿았으면 더 깊은 것
    let k = rows.length - 1;
    while (k >= 0 && v.of[h.move[rows[k]!]!] === v.of[h.move[i]!] && h.part[rows[k]!] !== h.part[i]) k--;
    if (k >= 0 && v.of[h.move[rows[k]!]!] === v.of[h.move[i]!]) {
      if (h.depth[i]! > h.depth[rows[k]!]! + 1e-6) rows[k] = i;
    } else rows.push(i);
  }
  return { move: Int32Array.from(rows, (i) => v.of[h.move[i]!]!), part: Uint8Array.from(rows, (i) => h.part[i]!), depth: Float64Array.from(rows, (i) => h.depth[i]!), at: Float64Array.from(rows.flatMap((i) => [h.at[i * 3]!, h.at[i * 3 + 1]!, h.at[i * 3 + 2]!])) };
}
/** 이동 번호를 담은 칸의 이름(SimLoad · SimAir · CutRow의 것) */
const MOVES = new Set(['move', 'at', 'last', 'touchAt']);
/** 깎는 양의 답: 칸마다 이동 번호만 바꾼다. 「at」이 자리(배열)인 칸은 그대로 */
function narrowLoad(load: SimLoad, v: CompVia): SimLoad {
  const walk = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(walk);
    if (!x || typeof x !== 'object' || ArrayBuffer.isView(x)) return x;
    const o = x as Record<string, unknown>;
    const out = Object.fromEntries(Object.entries(o).map(([k, y]) => [k, MOVES.has(k) && typeof y === 'number' ? (y < 0 ? y : (v.of[y] ?? y)) : walk(y)]));
    // 허공의 길이 시작하는 데: 그 이동의 앞 조각들까지
    if (typeof o.along === 'number' && typeof o.move === 'number') for (let k = v.at[v.of[o.move]!]!; k < o.move; k++) (out.along as number) += lengthOf(v, k);
    return out;
  };
  return walk(load) as SimLoad;
}

/** 워커의 답 → 프로그램의 이동 번호로. 목표 자리는 화면이 보낸 그대로(asked) */
export function narrow(r: SimResponse, v: CompVia, asked: SimPosition | null): SimResponse {
  if (r.type === 'fixture') return r.result ? { ...r, result: { ...r.result, rows: r.result.rows.map((x) => ({ ...x, move: v.of[x.move]! })) } } : r;
  if (r.type === 'whole') {
    if (!r.result) return r;
    const { events: e, hits, load } = r.result;
    return { ...r, result: { ...r.result, events: narrowEvents(e.move, e.depth, v), hits: narrowHits(hits, v), ...(load ? { load: narrowLoad(load, v) } : {}) } };
  }
  if (r.type !== 'update') return r;
  const { events, moreEvents: more, loose, hits, load, ...rest } = r;
  const all = narrowEvents([...events.map((e) => e.move), ...(more?.move ?? [])], [...events.map((e) => e.depth), ...(more?.depth ?? [])], v);
  const n = events.length;
  const out: SimUpdate = { ...rest, at: fromVia(v, r.at), target: asked ?? fromVia(v, r.target), events: Array.from(all.move.subarray(0, n), (move, k) => ({ move, depth: all.depth[k]! })) };
  if (all.move.length > n) out.moreEvents = { move: all.move.slice(n), depth: all.depth.slice(n) };
  if (loose) {
    // 한 이동의 조각 가운데 하나라도 틀림없이 닿았으면 그 이동은 확실하다
    const unsure = new Set(loose);
    const sure = new Set<number>();
    for (const list of [events.map((e) => e.move), more?.move ?? []]) for (const k of list) if (!unsure.has(k)) sure.add(k < 0 ? -1 : v.of[k]!);
    out.loose = Int32Array.from(new Set([...loose].map((k) => (k < 0 ? -1 : v.of[k]!)).filter((k) => !sure.has(k))));
  }
  if (hits) out.hits = narrowHits(hits, v);
  if (load) out.load = narrowLoad(load, v);
  return out;
}
