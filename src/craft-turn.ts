/**
 * 647차: 선반의 가공 짓기 — 단면 · 바깥과 안지름의 계단(황삭과 정삭) · 축 위 드릴 · 홈 · 나사 · 절단의 길(순수 셈. 글은 craft-turn-write.ts, 다시 읽은 것과 견주기는 craft-turn-check.ts, 화면은 src/app/craft-turn-ui.ts).
 *
 * 앱은 회전수 · 이송 · 깊이 · 나사의 골을 지어 내지 않는다. 넣은 치수에서 날 끝이 갈 길만 셈하고, 넣은 대로 깎을 수 없으면 짓지 않고 까닭을 준다.
 *
 * **좌표**. 셈은 모두 (z, w)에서 한다: 바깥은 w = 반지름, 안은 w = −반지름이다. 두 쪽 모두 살이 w가 작은 쪽에 있고 척으로 갈수록 w가 커지므로 같은 셈으로 푼다.
 *
 * **모양**은 계단의 표다: 앞에서부터 지름과 끝의 Z, 앞쪽 볼록한 귀(모따기 · 둥글림), 뒤쪽 오목한 귀의 둥글림. 바깥은 척으로 갈수록 굵어지고 안은 가늘어져야 한다: 날의 뒤쪽 각을 모르므로 들어갔다 나오는 데는 짓지 않는다.
 *
 * 650차: 도면에서 읽은 단면(job.form — 테이퍼와 원호)은 craft-form.ts의 셈으로 같은 길을 짓는다. 아래의 표는 둘이 같다. 노즈가 들어가지 못하는 귀는 계단에서는 짓지 않고, 도면에서는 남는 자리와 두께(left)를 준다.
 *
 * **노즈의 길**(road): 살에서 d(노즈 반지름 + 남길 살)만큼 떨어진 노즈의 중심이 지나는 길. 계단 하나마다 볼록한 귀를 d만큼 옮긴 선(cap)을 짓고, 그 가운데 가장 바깥의 것을 이어 붙인다. 짧은 턱보다 d가 크면 이웃한 선이 서로 만나는 데서 갈아탄다.
 * 오목한 귀는 둥글림 q가 d보다 크면 q − d의 원호로 돈다. 적는 자리는 노즈의 중심이 아니라 가상의 날 끝(중심에서 척 쪽과 축 쪽으로 노즈 반지름만큼)이다.
 *
 * | 가공 | 길 |
 * |---|---|
 * | 단면 | 바깥에서 축을 노즈만큼 지나서까지(관이면 구멍의 벽을 지나서까지). 층마다 앞으로 물러나 돌아온다 |
 * | 황삭 | 넣은 깊이를 넘지 않게 고르게 나눈 층을 척 쪽으로. 층마다 길(road)에 닿는 데서 멈춰 45도로 물러난다. 끝에 길을 한 번 따라가 턱의 계단을 없앤다 |
 * | 정삭 | 남길 살 없이 길을 한 번 |
 * | 드릴 | 축 위에서. 나눠 들어가면 한 번마다 밖으로 나온다 |
 * | 홈 · 절단 | 날의 폭으로 곧게. 폭이 넓으면 겹쳐 가며 여러 번 |
 * | 나사 | 골의 깊이를 횟수로 나눠(단면적이 고르게) 같은 Z에서 시작해 같은 리드로 |
 *
 * 일의 양: 층 수 × 계단 수.
 */
import { climb, farOf, formAt, nooks, roadAlong, roadOver, withinStock, type Nook, type TurnForm } from './craft-form';
import { backAt, between, dive, dropOf, flip, highestOn, lower, lowestOn, reached, sharpOf, slice, spansOf, tallOf, under, type Lean, type Span } from './craft-flank';
import { arcEdge, headingAt, lineEdge, part, pointAt, type Edge } from './rest-curve';
import type { TurnLeft } from './sim/turn-solid';

type TurnKind = 'face' | 'rough' | 'finish' | 'drill' | 'groove' | 'thread' | 'part';
export type TurnSide = 'out' | 'in';
export interface TurnCraftTool {
  /** 공구 번호와 보정 번호(없으면 공구 번호) */
  call: number;
  offset: number | null;
  /** 날이 향한 쪽: 척 쪽(오른손 바깥 바이트 · 보링 바)이거나 그 반대 */
  way: 'chuck' | 'front';
  /** 날 끝(홈 날은 귀)의 반지름 */
  r: number;
  /** 홈과 절단: 날의 폭. 드릴: 지름과 끝 각. 안쪽: 바의 지름 */
  width: number;
  dia: number;
  angle: number;
  bar: number;
  /** 회전수이거나 절삭 속도(m/min · ft/min)와 가장 빠른 회전수 */
  css: boolean;
  speed: number;
  max: number | null;
  /** 한 바퀴에 나아가는 거리 */
  feed: number;
  /** 651차: 날의 두 변(도면에서 읽은 모양에서만). 넣지 않았으면 들어갔다 나오는 데를 메워 둔다. out = 안쪽: 바에서 날 끝이 나온 길이 */
  lean?: (Lean & { out: number }) | null;
}
/** 계단 하나: 지름, 끝의 Z, 앞쪽 볼록한 귀, 뒤쪽 오목한 귀의 둥글림 */
export interface TurnStep {
  dia: number;
  z: number;
  edge: 'sharp' | 'chamfer' | 'round';
  size: number;
  root: number;
}
export interface TurnCraftPart {
  kind: TurnKind;
  side: TurnSide;
  tool: TurnCraftTool;
  /** 한 번에 깎는 깊이(반지름으로. 단면은 Z로), 정삭으로 남길 살(살에 수직인 두께) */
  down: number;
  leave: number;
  /** 단면: 남길 앞면. 드릴: 날 끝의 깊이. 홈: 척 쪽 벽. 절단: 부품의 뒷면. 나사: 끝 */
  z: number;
  /** 드릴: 한 번에 들어가는 깊이(0 = 한 번에) */
  q: number;
  /** 홈: 폭과 바닥의 지름 */
  width: number;
  dia: number;
  /** 나사: 처음의 Z, 피치, 골의 깊이, 횟수, 앞에서 달려 들어갈 거리와 끝에서 더 갈 거리 */
  start: number;
  pitch: number;
  depth: number;
  times: number;
  run: number;
  over: number;
}
export interface TurnCraftJob {
  /**
   * 봉의 바깥지름과 안지름(봉이면 0), 앞 끝의 Z, 길이, 척이 무는 길이
   * 652차: left = 돌려 물린 부품이면 앞 물림이 깎고 남긴 모양(바깥지름과 길이는 그것을 두르는 크기), jaw = 조의 바깥 반지름(모르면 없음 — 조의 앞면보다 척 쪽은 모두 막힌 것으로 본다)
   */
  stock: { outer: number; inner: number; front: number; length: number; grip: number; left?: TurnLeft; jaw?: number };
  /** 척의 조와 떨어질 거리, 소재에서 뗄 거리 */
  clear: number;
  gap: number;
  /** 공구를 바꾸는 자리(지름과 Z) */
  safe: { dia: number; z: number };
  /** 다 깎은 앞면의 Z와 바깥 · 안의 계단 */
  face: number;
  out: TurnStep[];
  in: TurnStep[];
  /** 650차: 도면에서 읽은 모양. 있으면 그 쪽의 계단은 쓰지 않는다 */
  form?: Partial<Record<TurnSide, TurnForm>>;
  /** 프로그램의 1이 몇 mm인가(도면에서 읽은 모양에서만) */
  mm?: number;
  parts: TurnCraftPart[];
}
/** 날 끝(가상)의 자리로 가는 길. how 0 급속, 1 이송, 2 나사. x는 반지름 */
interface TurnMove {
  how: 0 | 1 | 2;
  x: number;
  z: number;
  arc?: { cx: number; cz: number; sweep: number };
}
export interface TurnCut {
  part: number;
  steps: TurnMove[];
  /** 층(나눠 들어간 수 · 나사의 횟수)과 가장 두꺼운 한 번 */
  passes: number;
  deep: number;
  /** 이 가공 뒤에 남은 살(황삭) */
  skin: number;
  /** 650차: 도면의 모양에서 노즈가 들어가지 못해 더 남는 귀들 */
  left?: Nook[];
  /** 깎기 시작한 겉의 w(도면의 모양에서만) */
  surface?: number;
  /** 651차: 이 가공이 깎은 겉들(노즈의 둥근 귀는 빼고. met = 끝이 소재의 겉이나 앞의 가공이 깎은 겉에 닿음)과, 이 가공 뒤의 겉 모두 */
  spans?: Pick<Span, 'edges' | 'met'>[];
  after?: Edge[];
  /** 그 겉 위에 앞의 황삭이 남긴 살이 그대로 있는 데와 두께 */
  skins?: { from: number; to: number; t: number }[];
}
export type TurnReason = 'stock' | 'safe' | 'shape' | 'order' | 'back' | 'corner' | 'big' | 'front' | 'grip' | 'length' | 'nose' | 'hand' | 'bar' | 'hole' | 'thick' | 'nothing' | 'cap' | 'narrow' | 'runout' | 'lead' | 'edge' | 'gone' | 'wall' | 'tool' | 'offset' | 'many' | 'lean' | 'dip' | 'no-dip' | 'back-first' | 'back-skin' | 'hold';
/** part = 몇째 가공(-1 = 모두의 값), step = 모양의 몇째 줄 */
export interface TurnWhy {
  part: number;
  side?: TurnSide;
  step?: number;
  text: TurnReason;
  at: number[];
}

const ROOT = Math.SQRT2;
const TINY = 1e-9;
/** 지을 이동이 이보다 많으면 넣은 값을 다시 보게 한다 */
const MANY = 1_000_000;
const QUARTER = Math.PI / 2;
/** 계단을 (z, w)로: 끝의 z, w, 볼록한 귀와 오목한 귀 */
interface Stair {
  z: number;
  w: number;
  edge: TurnStep['edge'];
  size: number;
  root: number;
}
export const stairsOf = (steps: readonly TurnStep[], side: TurnSide): Stair[] => steps.map((s) => ({ z: s.z, w: ((side === 'out' ? 1 : -1) * s.dia) / 2, edge: s.size > TINY ? s.edge : 'sharp', size: s.edge === 'sharp' ? 0 : s.size, root: s.root }));

/** 표의 모양: z에서의 w. 앞면보다 앞이면 −∞, 끝 계단보다 척 쪽이면 +∞ */
export function shapeAt(face: number, stairs: readonly Stair[], z: number): number {
  if (z > face) return -Infinity;
  let z0 = face;
  for (const s of stairs) {
    if (z >= s.z) {
      const [a, b] = [z0 - z, z - s.z];
      const cut = a >= s.size ? 0 : s.edge === 'round' ? s.size - Math.sqrt(s.size ** 2 - (s.size - a) ** 2) : s.edge === 'chamfer' ? s.size - a : 0;
      return s.w - cut + (b >= s.root ? 0 : s.root - Math.sqrt(s.root ** 2 - (s.root - b) ** 2));
    }
    z0 = s.z;
  }
  return Infinity;
}
/** 계단 하나의 볼록한 귀에서 d만큼 떨어진 선: 앞면의 옆에서 시작해 척 쪽으로 to까지. 귀의 자리는 (z, w) */
function capOf(z: number, { w, edge, size }: Stair, d: number, to: number): Edge[] {
  const out: Edge[] = [];
  const bend = (cz: number, cw: number, r: number, a0: number, sweep: number): void => void (r > TINY && out.push(arcEdge(cz, cw, r, a0, sweep)));
  if (edge === 'round') bend(z - size, w - size, size + d, 0, QUARTER);
  else if (edge === 'chamfer') {
    const h = d / ROOT;
    bend(z, w - size, d, 0, QUARTER / 2);
    out.push(lineEdge(z + h, w - size + h, z - size + h, w + h));
    bend(z - size, w, d, QUARTER / 2, QUARTER / 2);
  } else bend(z, w, d, 0, QUARTER);
  out.push(lineEdge(z - size, w + d, to, w + d));
  return out;
}
/** 선의 z에서의 w(선이 시작하기 앞이면 −∞). z는 척으로 갈수록 작다 */
function heightOf(cap: readonly Edge[], z: number): number {
  if (z > cap[0]!.ax) return -Infinity;
  for (const e of cap) if (z >= e.bx - TINY) return e.r ? e.cy + Math.sqrt(Math.max(0, e.r * e.r - (z - e.cx) ** 2)) : e.ax - e.bx < TINY ? e.by : e.ay + ((e.by - e.ay) * (e.ax - z)) / (e.ax - e.bx);
  return cap[cap.length - 1]!.by;
}
/** 토막에서 z를 지나는 몫 */
const shareAt = (e: Edge, z: number): number => Math.min(1, Math.max(0, e.r ? (Math.acos(Math.max(-1, Math.min(1, (z - e.cx) / e.r))) - e.a0) / e.sweep : e.ax - e.bx < TINY ? 0 : (e.ax - z) / (e.ax - e.bx)));

/**
 * 살에서 d만큼 떨어진 길. 첫 토막은 앞의 공기 속(gap만큼)에서 들어가는 것이고, 끝 계단의 어깨를 따라 w = out까지 나온다
 */
export function roadOf(face: number, stairs: readonly Stair[], d: number, gap: number, out: number): Edge[] {
  const n = stairs.length;
  const last = stairs[n - 1]!.z + d;
  const caps = stairs.map((s, k) => capOf(k ? stairs[k - 1]!.z : face, s, d, last));
  /** 살아남은 계단과, 거기서 시작하는 z */
  const live: { k: number; from: number }[] = [{ k: 0, from: Infinity }];
  for (let k = 1; k < n; k++) {
    const start = caps[k]![0]!.ax;
    for (;;) {
      const top = live[live.length - 1]!;
      // 새 선이 앞의 것보다 높아지는 자리
      let [lo, hi] = [last, start];
      if (heightOf(caps[k]!, start) < heightOf(caps[top.k]!, start) - TINY) {
        for (let q = 0; q < 60; q++) {
          const mid = (lo + hi) / 2;
          if (heightOf(caps[k]!, mid) < heightOf(caps[top.k]!, mid)) hi = mid;
          else lo = mid;
        }
        lo = hi;
      } else lo = start;
      if (live.length > 1 && lo >= top.from - TINY) {
        live.pop();
        continue;
      }
      live.push({ k, from: lo });
      break;
    }
  }
  const road: Edge[] = [];
  let [z, w] = [0, 0];
  const line = (u: number, v: number): void => {
    if (Math.hypot(u - z, v - w) > TINY) road.push(lineEdge(z, w, u, v));
    [z, w] = [u, v];
  };
  for (const [i, { k, from }] of live.entries()) {
    const to = live[i + 1]?.from ?? last;
    /** 다음 계단의 어깨까지 곧게 온 것이면 오목한 귀의 둥글림 */
    const q = i + 1 < live.length && live[i + 1]!.k !== k + 1 ? 0 : stairs[k]!.root;
    const bend = q > d + TINY ? q - d : 0;
    for (const e of caps[k]!) {
      const [s0, s1] = [Number.isFinite(from) ? shareAt(e, Math.min(from, e.ax)) : 0, shareAt(e, Math.max(to + bend, e.bx))];
      if (e.bx > from - TINY || e.ax < to + bend + TINY || s1 - s0 < TINY) continue;
      const p = part(e, s0, s1);
      if (!road.length && !i && !z && !w) [z, w] = [p.ax, p.ay];
      line(p.ax, p.ay);
      road.push(p);
      [z, w] = [p.bx, p.by];
    }
    if (bend) {
      line(to + bend, stairs[k]!.w + d);
      const e = arcEdge(stairs[k]!.z + q, stairs[k]!.w + q, bend, -QUARTER, -QUARTER);
      road.push(e);
      [z, w] = [e.bx, e.by];
    }
  }
  line(last, Math.max(w, out));
  // ── 들어가기 ──
  // 뾰족한 귀와 모따기는 그 선을 공기 속으로 늘인 데서 시작한다(귀를 도는 원호는 뺀다). 둥근 귀는 앞면에 접하며 시작하므로 45도로 다가간다
  const { edge } = stairs[0]!;
  const corner = d > TINY;
  const [arc, next] = corner ? road : [null, road[0]];
  // 첫 계단이 d보다 짧으면 귀를 돌자마자 턱이라 늘일 선이 없다
  const plain = edge !== 'round' && !!next && !next.r && headingAt(next, 0)[0] < -TINY && (!arc || (arc.r > 0 && Math.abs(arc.sweep) > (edge === 'chamfer' ? QUARTER / 2 : QUARTER) - 1e-6));
  if (plain && corner) road.shift();
  const first = road[0]!;
  const [hz, hw] = headingAt(first, 0);
  const [bz, bw] = plain ? [-hz, -hw] : [1 / ROOT, -1 / ROOT];
  const back = Math.max(gap, (face + d + gap - first.ax) / bz);
  return [lineEdge(first.ax + bz * back, first.ay + bw * back, first.ax, first.ay), ...road];
}
/** 길이 처음으로 높이 c에 이르는 z */
export function reach(road: readonly Edge[], c: number): number {
  for (const e of road.slice(1)) {
    if (e.by < c - TINY) continue;
    if (e.ay >= c - TINY) return e.ax;
    if (!e.r) return e.ax + ((e.bx - e.ax) * (c - e.ay)) / (e.by - e.ay);
    let [lo, hi] = [0, 1];
    for (let k = 0; k < 60; k++) {
      const mid = (lo + hi) / 2;
      if (pointAt(e, mid)[1] < c) lo = mid;
      else hi = mid;
    }
    return pointAt(e, hi)[0];
  }
  return road[road.length - 1]!.bx;
}

/** 652차: 앞 물림이 남긴 구멍들. 앞면에서 척 쪽으로 가며 좁아지는 데마다(다시 넓어지는 데는 좁은 것으로 본다) */
function holesIn(left: Readonly<TurnLeft>): State['holes'] {
  const out: State['holes'] = [];
  let r = Infinity;
  for (const s of [...left].reverse()) {
    const now = Math.min(r, s.iv[0]!, s.iv[1]!);
    if (now < r - TINY && r < Infinity && r > TINY) out.push({ r, full: s.z1 });
    r = now;
  }
  return r > TINY && r < Infinity ? [...out, { r, full: left[0]!.z0 }] : out;
}

/** 어떤 날인가: 같은 번호의 공구가 두 가지 날일 수는 없다 */
export const sortOf = (p: Pick<TurnCraftPart, 'kind' | 'side'>): 'od' | 'id' | 'drill' | 'groove' | 'od-thread' | 'id-thread' => (p.kind === 'drill' ? 'drill' : p.kind === 'groove' || p.kind === 'part' ? 'groove' : p.kind === 'thread' ? (p.side === 'in' ? 'id-thread' : 'od-thread') : p.kind !== 'face' && p.side === 'in' ? 'id' : 'od');

type Bad = (text: TurnReason, ...at: number[]) => void;
/** 모양이 지을 수 있는 꼴인가. w0 = 소재의 겉 */
function checkShape(job: TurnCraftJob, side: TurnSide, no: (step: number, text: TurnReason, ...at: number[]) => void): void {
  const list = side === 'out' ? job.out : job.in;
  const s = stairsOf(list, side);
  const { outer, inner } = job.stock;
  for (const [k, t] of s.entries()) {
    const z0 = k ? s[k - 1]!.z : job.face;
    const d = list[k]!.dia;
    if (t.z >= z0 - TINY) no(k, 'order', t.z, z0);
    if (k && t.w < s[k - 1]!.w - TINY) no(k, 'back', d, list[k - 1]!.dia);
    if (side === 'out' ? d > outer + TINY : d >= outer - TINY) no(k, 'big', d, outer);
    if (side === 'out' ? d <= inner + TINY : d < inner - TINY) no(k, 'big', d, inner);
    // 귀의 둥글림과 모따기가 드는가: 길이와 턱의 높이
    const wall = k + 1 < s.length ? s[k + 1]!.w - t.w : (side === 'out' ? outer : -inner) / 2 - t.w;
    const long = z0 - t.z;
    if (t.size + (wall > TINY ? t.root : 0) > long + TINY) no(k, 'corner', t.size + t.root, long);
    const next = s[k + 1];
    if (next && wall > TINY && t.root + next.size > wall + TINY) no(k, 'corner', t.root + next.size, wall);
    const meat = side === 'out' ? (d - inner) / 2 : (outer - d) / 2;
    if (!k && t.size > meat + TINY) no(k, 'corner', t.size, meat);
  }
}
/** 도면의 모양이 소재에 드는가 */
function checkForm(job: TurnCraftJob, side: TurnSide, { edges }: TurnForm, no: Bad): void {
  const { outer, inner } = job.stock;
  const [first, last] = [edges[0], edges[edges.length - 1]];
  if (!first || !last) return no('shape');
  if (Math.abs(first.ax - job.face) > 1e-5) no('front', first.ax, job.face);
  if (side === 'out' && 2 * last.by > outer + 1e-5) no('big', 2 * last.by, outer);
  if (side === 'out' && inner > 0 && 2 * first.ay <= inner + TINY) no('big', 2 * first.ay, inner);
  if (side === 'in' && -2 * first.ay >= outer - TINY) no('big', -2 * first.ay, outer);
}
/** 앞의 공기 속에서 노즈의 길로 들어가 따라가는 이동들을 더한다 */
function follow(road: readonly Edge[], s: number, r: number, near: number, steps: TurnMove[], mm: number): void {
  const to = (how: 0 | 1, x: number, z: number): void => void steps.push({ how, x, z });
  const first = road[0]!;
  to(0, s * (first.ay - r), Math.max(near, first.ax - r));
  if (first.ax - r < near - TINY) to(1, s * (first.ay - r), first.ax - r);
  trace(road, s, r, steps, mm, 1);
}
/** 노즈의 길을 따라간다. 거의 곧은 원호와 아주 짧은 원호는 곧은 선으로. way = −1이면 Z를 뒤집은 그림의 길 */
function trace(road: readonly Edge[], s: number, r: number, steps: TurnMove[], mm: number, way: 1 | -1): void {
  const to = (how: 0 | 1, x: number, z: number): void => void steps.push({ how, x, z });
  for (const e of road) {
    const sag = e.r ? e.r * (1 - Math.cos(e.sweep / 2)) : 0;
    // 중심의 수가 큰 원호는 받지 않는 기계가 있다: 처짐 0.0005 mm의 직선들로
    const n = e.r && (sag < 4e-4 / mm || e.r > 5e4 / mm) ? Math.max(1, Math.ceil(Math.sqrt((sag * mm) / 5e-4))) : 0;
    if (e.r && !n) {
      steps.push({ how: 1, x: s * (e.by - r), z: way * (e.bx - r), arc: { cx: s * (e.cy - r), cz: way * (e.cx - r), sweep: way * s * e.sweep } });
      continue;
    }
    for (let k = 1; k <= Math.max(1, n); k++) {
      const [z, w] = k >= n ? [e.bx, e.by] : pointAt(e, k / n);
      const last = steps[steps.length - 1]!;
      if (Math.hypot(s * (w - r) - last.x, way * (z - r) - last.z) > TINY) to(1, s * (w - r), way * (z - r));
    }
  }
}
/** 높이가 같은 이웃 계단을 하나로(턱이 없다), 소재의 겉과 같은 끝 계단은 깎을 것이 없다 */
function usable(stairs: readonly Stair[], surface: number): Stair[] {
  const out: Stair[] = [];
  for (const s of stairs) {
    const top = out[out.length - 1];
    if (top && Math.abs(top.w - s.w) < TINY) out[out.length - 1] = { ...top, z: s.z, root: s.root };
    else if (s.w < surface - TINY) out.push(s);
  }
  return out;
}

/** 지금까지 깎은 모양 */
interface State {
  front: number;
  /** 바깥 · 안에 남은 살(다 깎은 모양에서 잰 것. null = 아직 소재의 겉) */
  skin: Record<TurnSide, number | null>;
  /** 구멍: 끝까지 제 지름인 깊이와 지름(깊은 것은 가늘다) */
  holes: { r: number; full: number }[];
  /** 650차: 도면의 안 모양대로 깎은 구멍과 남은 살, 바깥을 마지막으로 깎은 노즈의 반지름(남길 살까지) */
  bore: { edges: readonly Edge[]; skin: number } | null;
  nose: number;
  /** 쪽마다 앞의 가공이 도면의 귀에 남긴 것 */
  left: Record<TurnSide, Nook[]>;
  /** 651차: 지금까지 깎은 겉(남은 살 skin은 빼고)과, 앞의 황삭이 남긴 살이 그대로 있는 데들. 653차: 데들도 쪽마다(안의 것이 바깥으로 섞이면 바깥의 겉과 견준다) */
  goal: Record<TurnSide, Edge[] | null>;
  skins: Record<TurnSide, { from: number; to: number; t: number }[]>;
  /** 홈들 [왼쪽, 오른쪽, 바닥의 반지름] */
  grooves: [number, number, number][];
  parted: number | null;
}

/** 가공마다의 길. 하나라도 지을 수 없으면 까닭들 */
export function* makeTurn(job: TurnCraftJob): Generator<void, { ok: true; cuts: TurnCut[] } | { ok: false; whys: TurnWhy[] }> {
  const whys: TurnWhy[] = [];
  const cuts: TurnCut[] = [];
  const { stock, gap, safe } = job;
  const [R, Ri] = [stock.outer / 2, stock.inner / 2];
  const all: Bad = (text, ...at) => void whys.push({ part: -1, text, at });
  if (!(stock.outer > stock.inner)) all('stock', stock.outer, stock.inner);
  if (!(stock.grip < stock.length)) all('grip', stock.grip, stock.length);
  if (safe.dia < stock.outer + 2 * gap || safe.z < Math.max(stock.front, job.face) + gap) all('safe', safe.dia, safe.z, stock.outer + 2 * gap, Math.max(stock.front, job.face) + gap);
  const forms: Record<TurnSide, TurnForm | null> = { out: job.form?.out ?? null, in: job.form?.in ?? null };
  const fine = 0.005 / (job.mm ?? 1);
  for (const side of ['out', 'in'] as const) if (forms[side]) checkForm(job, side, forms[side], (text, ...at) => void whys.push({ part: -1, side, text, at }));
  else checkShape(job, side, (step, text, ...at) => void whys.push({ part: -1, side, step, text, at }));
  const [outs0, ins0] = [forms.out ? [] : stairsOf(job.out, 'out'), forms.in ? [] : stairsOf(job.in, 'in')];
  /** 들어갔다 나오는 데까지 깎는 날이 있으면 그려진 겉 그대로 본다 */
  const skinOf = (side: TurnSide): readonly Edge[] | null => ((f) => f && (job.parts.some((p) => p.side === side && p.tool.lean) ? (f.bare ?? f.edges) : f.edges))(forms[side]);
  const goalAt = (side: TurnSide, z: number): number => ((f) => (f ? formAt(f, z) : shapeAt(job.face, side === 'out' ? outs0 : ins0, z)))(skinOf(side));
  if (!whys.length && (ins0.length || forms.in)) {
    // 바깥과 안의 모양 사이에 살이 남나: 두 모양의 꺾이는 자리마다 앞뒤로
    const spots = [outs0, ins0].flatMap((l) => l.flatMap((q, k) => { const z0 = k ? l[k - 1]!.z : job.face; return [z0, z0 - q.size / 2, z0 - q.size, q.z + q.root, q.z].flatMap((z) => [z - 1e-6, z + 1e-6]); }));
    for (const f of [skinOf('out'), skinOf('in')]) for (const e of f ?? []) for (const s of [0, 0.25, 0.5, 0.75, 1]) spots.push(pointAt(e, s)[0] - 1e-6, pointAt(e, s)[0] + 1e-6);
    for (const z of spots) {
      const [o, n] = [Math.min(R, goalAt('out', z)), goalAt('in', z)];
      if (z > job.face || n === Infinity || o + n > TINY) continue;
      all('wall', z, 2 * o, -2 * n);
      break;
    }
  }
  /** 조의 앞면에서 clear만큼 앞: 바깥의 날은 여기보다 척 쪽으로 가지 않는다 */
  const wall = stock.front - stock.length + stock.grip + job.clear;
  const back = stock.front - stock.length;
  /** 이보다 깊이 들어가면 봉의 끝을 지난다. 652차: 돌려 물린 부품은 뚫고 나가야 구멍이 다 뚫린다(멈춤쇠는 부르는 쪽이 말한다) */
  const deepest1 = stock.left ? -Infinity : back;
  const now: State = { front: stock.front, skin: { out: null, in: null }, holes: stock.left ? holesIn(stock.left) : stock.inner > 0 ? [{ r: Ri, full: back }] : [], grooves: [], parted: null, bore: null, nose: 0, left: { out: [], in: [] }, goal: { out: null, in: null }, skins: { out: [], in: [] } };
  const outs = usable(outs0, R);
  /** 도면의 바깥 모양에서 소재 안에 드는 데 */
  const skinned = forms.out && withinStock(forms.out.edges, R);
  const ins = ins0;
  /** z에서의 구멍(없으면 0) */
  const holeAt = (z: number): number => now.holes.reduce((r, h) => (z >= h.full - TINY ? Math.max(r, h.r) : r), ((b) => (b && z >= b.edges[b.edges.length - 1]!.bx + b.skin ? Math.max(0, -formAt(b.edges, Math.min(b.edges[0]!.ax, z - b.skin)) - b.skin) : 0))(now.bore));
  /** a ~ b에서 지금 가장 굵은 반지름 */
  const outerIn = (a: number, b: number): number => {
    if (now.skin.out === null) return R;
    if (skinned) {
      const { edges: l } = skinned;
      // 척으로 갈수록 굵어지므로 가장 척 쪽의 것이다
      // 누운 앞날은 턱의 앞에 비탈을 남긴다: 정말 깎은 겉이 그보다 높으면 그것이다
      const real = now.goal.out ? highestOn(now.goal.out, b, a) : 0;
      // 귀에 남은 둥근 살은 그 귀의 곁에만 있다: 노즈가 두 겉에 닿는 데까지
      const nook = now.left.out.reduce((v, o) => ((far) => (o.z > a - far && o.z < b + far ? Math.max(v, o.t) : v))(Math.sqrt(o.t * o.t + 2 * o.t * now.nose) + TINY), 0);
      return !l.length || a < l[l.length - 1]!.bx - TINY ? R : Math.min(R, Math.max(0, real, formAt(l, Math.min(l[0]!.ax, a + 1e-6))) + now.skin.out + nook);
    }
    let most = 0;
    let z0 = Infinity;
    for (const s of outs) {
      if (s.z < b - TINY && z0 > a + TINY) most = Math.max(most, s.w + now.skin.out);
      z0 = s.z;
    }
    return z0 > a + TINY ? R : Math.min(R, most);
  };
  const tools = new Map<number, TurnCraftTool & { as: string }>();
  const offsets = new Map<number, number>();
  for (const [k, p] of job.parts.entries()) {
    yield;
    const was = whys.length;
    const no: Bad = (text, ...at) => void whys.push({ part: k, text, at });
    const { tool: t } = p;
    const same = tools.get(t.call);
    const as = sortOf(p);
    if (same && (same.as !== as || Math.abs(same.r - t.r) > TINY || Math.abs(same.width - t.width) > TINY || Math.abs(same.dia - t.dia) > TINY || same.way !== t.way || (same.lean && t.lean && (['lead', 'trail', 'spare', 'long', 'hold', 'out'] as const).some((q) => same.lean![q] !== t.lean![q])))) no('tool', t.call);
    // 각을 넣지 않은 가공은 모르는 것일 뿐 다른 날이 아니다
    tools.set(t.call, { ...(same ?? { ...t, as }), lean: same?.lean ?? t.lean ?? null });
    const off = t.offset ?? t.call;
    if ((offsets.get(off) ?? t.call) !== t.call) no('offset', off);
    offsets.set(off, offsets.get(off) ?? t.call);
    if (t.css && !t.max) no('cap');
    if (now.parted !== null) no('gone', now.parted + 1);
    if (whys.length && whys[0]!.part < 0) continue;
    /** 이 가공을 지을 수 없으면, 뒤의 가공은 이것이 된 것으로 치고 본다: 까닭 하나가 뒤로 번져 엉뚱한 까닭이 되지 않게 */
    const failed = (): boolean => {
      if (whys.length === was) return false;
      if (p.kind === 'face') now.front = Math.min(now.front, p.z);
      else if (p.kind === 'rough' || p.kind === 'finish') now.skin[p.side] = p.kind === 'finish' ? 0 : p.leave;
      else if (p.kind === 'drill') now.holes.push({ r: t.dia / 2, full: p.z });
      if (p.side === 'in' && (p.kind === 'rough' || p.kind === 'finish')) {
        for (const q of ins) now.holes.push({ r: -q.w, full: q.z });
        if (forms.in?.edges.length) now.bore = { edges: forms.in.edges, skin: 0 };
      }
      return true;
    };
    if (failed()) continue;
    const steps: TurnMove[] = [];
    const to = (how: 0 | 1 | 2, x: number, z: number): void => void steps.push({ how, x, z });
    const near = now.front + gap;
    let [passes, deep, skin] = [0, 0, 0];
    /** 바깥에서 하는 가공의 처음과 끝: 앞의 바깥 */
    const outside = (): void => to(0, R + gap, near);

    if (p.kind === 'face') {
      if (t.way !== 'chuck') no('hand');
      if (p.z >= now.front - TINY) no('nothing', p.z, now.front);
      if (p.z < wall) no('grip', p.z, wall);
      if (failed()) continue;
      const n = Math.ceil((now.front - p.z) / p.down - 1e-9);
      if (n * 5 > MANY) {
        no('many', n);
        continue;
      }
      // 노즈의 가운데가 축(관이면 구멍의 벽)에 이르러야 다 깎인다
      const hole = holeAt(p.z);
      const end = Math.max(-t.r, hole ? hole - t.r - gap : -t.r);
      outside();
      for (let i = 1; i <= n; i++) {
        const z = i === n ? p.z : now.front - ((now.front - p.z) * i) / n;
        to(0, R + gap, z);
        to(1, end, z);
        to(0, end, z + gap);
        to(0, R + gap, z + gap);
      }
      [passes, deep] = [n, (now.front - p.z) / n];
      now.front = p.z;
    } else if (p.kind === 'drill') {
      const r = t.dia / 2;
      if (r >= R) no('big', t.dia, stock.outer);
      if (p.z >= now.front - TINY) no('nothing', p.z, now.front);
      if (p.z < deepest1 - TINY) no('length', p.z, back);
      // 다 깎은 바깥과 홈의 바닥이 구멍보다 굵어야 벽이 남는다
      outs.forEach((q, i) => {
        const z0 = i ? outs[i - 1]!.z : job.face;
        if (z0 > p.z + TINY && q.w - q.size <= r + TINY && !whys.some((x) => x.part === k && x.text === 'wall')) no('wall', z0, 2 * (q.w - q.size), t.dia);
      });
      // 도면의 모양은 앞면에서 가장 가늘다. 꼭 구멍만 하면 앞면이 모서리로 끝나는 부품이다
      if (forms.out && p.z < job.face - TINY && forms.out.edges[0]!.ay < r - TINY) no('wall', job.face, 2 * forms.out.edges[0]!.ay, t.dia);
      // 들어간 데까지 깎으면 그 바닥이 구멍보다 굵어야 한다
      const neck = job.parts.some((q) => q.side === 'out' && q.tool.lean) ? skinOf('out')!.flatMap((e) => (e.ax > p.z + TINY ? [[e.ax, e.ay], [Math.max(e.bx, p.z), formAt([e], Math.max(e.bx, p.z))]] : [])).reduce((q, v) => (v[1]! < q[1]! ? v : q), [0, Infinity]) : null;
      if (neck && neck[1]! < r - TINY && !whys.some((x) => x.part === k && x.text === 'wall')) no('wall', neck[0]!, 2 * neck[1]!, t.dia);
      const thin = now.grooves.find(([, h, f]) => h > p.z + TINY && f <= r + TINY);
      if (thin) no('wall', thin[1], 2 * thin[2], t.dia);
      if (failed()) continue;
      const all = now.front - p.z;
      const n = p.q > 0 ? Math.max(1, Math.ceil(all / p.q - 1e-9)) : 1;
      if (n * 3 > MANY) {
        no('many', n);
        continue;
      }
      to(0, 0, near);
      for (let i = 1; i <= n; i++) {
        const low = (j: number): number => (j === n ? p.z : now.front - (all * j) / n);
        if (i > 1) to(0, 0, Math.min(near, low(i - 1) + gap));
        to(1, 0, low(i));
        to(0, 0, near);
      }
      [passes, deep] = [n, all / n];
      const full = p.z + r / Math.tan((t.angle * Math.PI) / 360);
      if (full < now.front) now.holes.push({ r, full });
    } else if ((p.kind === 'rough' || p.kind === 'finish') && forms[p.side]) {
      // ── 도면에서 읽은 모양 ──
      const inner = p.side === 'in';
      const { edges: whole, bare = whole, beyond } = forms[p.side]!;
      const finish = p.kind === 'finish';
      const leave = finish ? 0 : p.leave;
      const had = now.skin[p.side];
      const lean = t.lean ?? null;
      const front = t.way === 'front';
      if (front && (!lean || inner)) no('hand');
      if (lean && !(lean.trail - lean.spare > 0 && lean.spare > 0 && lean.trail < 90 && lean.lead > 0 && lean.lead + lean.trail < 180)) no('lean', lean.lead, lean.trail, lean.spare);
      if (front && had === null) no('back-first');
      else if (front && had! > leave + TINY) no('back-skin', had!);
      if (failed()) continue;
      const tall = lean ? (inner ? Math.min(tallOf(lean), lean.out) : tallOf(lean)) : 0;
      /** 깎기 시작하는 겉마다: 이 날이 깎을 겉과, 겉보다 낮은 데들 */
      const plan = (w: number): { goal: Edge[]; spans: Span[]; whole: Edge[] } => ((goal) => ({ goal, ...spansOf(goal, w, beyond) }))(lean ? reached({ bare, surface: w, skin: had ?? 0, was: now.goal[p.side], beyond }, lean, front, tall) : whole);
      /** 깎기 시작하는 겉. 안이면 모양의 끝까지 제 지름으로 뚫린 구멍 가운데 가장 굵은 것 */
      const holes = inner ? [...now.holes].sort((x, y) => y.r - x.r) : [];
      /** 날 끝이 갈 가장 깊은 Z: 겉에 비스듬히 닿아 끝나면 그 자리를 노즈만큼 지난다 */
      const lowest = (l: readonly Span[]): number => l.reduce((z, q) => Math.min(z, q.edges[q.edges.length - 1]!.bx - (q.met ? t.r : 0)), Infinity);
      const hole = holes.find((h) => lowest(plan(-h.r).spans) >= h.full - TINY);
      const surface = inner ? -(hole?.r ?? 0) : R;
      const { goal, spans, whole: full } = plan(surface);
      if (inner && !hole) no('hole', ((z) => (z < Infinity ? z : whole[whole.length - 1]!.bx))(lowest(plan(-(holes[holes.length - 1]?.r ?? 0)).spans)));
      else if (!spans.length) no('nothing', 2 * Math.abs(whole[0]!.ay), 2 * Math.abs(surface));
      if (Math.abs(now.front - job.face) > TINY) no('front', now.front, job.face);
      // 앞날이 누웠으면 그 끝이 날 끝보다 나아간다
      const nosed = lean && lean.lead < 90 ? Math.max(0, lean.long * Math.cos((lean.lead * Math.PI) / 180) + t.r * (Math.sin((lean.lead * Math.PI) / 180) - 1)) : 0;
      const low = spans.length && !front ? lowest(spans) - nosed : 0;
      if (spans.length && !front && !inner && low < wall - TINY) no('grip', low, wall);
      if (spans.length && inner && lowest(spans) < deepest1 - TINY) no('length', lowest(spans), back);
      if (inner && hole && t.bar > 2 * hole.r - gap + TINY) no('bar', t.bar, 2 * hole.r, 2 * hole.r - gap);
      if (failed()) continue;
      const d = t.r + leave;
      const s = inner ? -1 : 1;
      const k0 = lean ? dropOf(lean) : 0;
      const sharp = lean ? sharpOf(lean) : 1.5;
      const way = front ? -1 : 1;
      const was = now.goal[p.side];
      /** 겉을 따라 한 번 걷을 살이 있는가 */
      const main = !front && (finish || had === null || had > leave + TINY);
      /** 겉을 따라 깎을 모양. 황삭에서는 들어간 데를 메운 것이나 앞의 가공이 남긴 것이고, 들어간 데는 그 뒤에 따로 깎는다: 앞의 어깨에 층의 계단이 남아 있으면 홀더가 거기에 먼저 닿는다 */
      const { spans: over, whole: ground } = !lean || finish || !main ? { spans, whole: full } : spansOf(was ? reached({ bare: climb([...goal, ...was], TINY, Infinity)!.edges, surface, skin: 0, beyond }, lean, false, tall) : climb(goal)!.edges, surface, beyond);
      const base = was ?? slice(ground, job.face, goal[goal.length - 1]!.bx);
      const rest = main ? leave : had!;
      /** 앞의 가공이 남긴 겉(처음이면 메운 겉)보다 이 날이 더 깊이 들어가는 데들(살의 두께까지) */
      const pockets = !lean || (finish && !was) ? [] : between(base, goal, fine).map((q) => ({ from: q.from, to: q.to, t: q.t + (finish ? had! : rest) }));
      if (front) for (const q of now.skins.out) if (q.t > leave + TINY && !pockets.some((o) => o.from > q.to && o.to < q.from)) pockets.push({ ...q });
      // 노즈가 두 데를 함께 만지면 하나로: 길은 들어간 데의 끝에서 노즈만큼 더 간다
      for (let i = 0; i + 1 < pockets.length; i++) {
        const [q, o] = [pockets[i]!, pockets[i + 1]!];
        if (o.from > q.to || q.to - o.from > 2 * d) continue;
        [q.to, q.t] = [Math.min(q.to, o.to), Math.max(q.t, o.t)];
        pockets.splice(i-- + 1, 1);
      }
      // 들어간 데의 길은 이웃한 겉까지 함께 두른 데서 잘라 쓴다
      const around = pockets.length || spans.some((q) => !q.open) ? roadOver(front ? flip(full) : full, d, front ? k0 : 0) : [];
      const w0 = spans.reduce((v, q) => Math.min(v, lowestOn(q.edges, Infinity, -Infinity)), surface);
      /** 앞면에서 들어가는 길. 끝의 턱이 노즈보다 낮으면 턱의 위 귀를 만지는 데까지 더 간다 */
      const roadIn = (q: Span): Edge[] => {
        const to1 = surface + gap + t.r;
        if (q.on) return roadAlong(q.edges, true, d, gap, to1, lean?.lead, q.on);
        const plain = roadAlong(q.edges, q.met, d, gap, to1, lean?.lead);
        const e = q.edges[q.edges.length - 1]!;
        return !lean || q.met || plain[plain.length - 1]!.ay <= surface ? plain : roadAlong([...q.edges, lineEdge(e.bx, e.by, e.bx, surface)], true, d, gap, to1, lean.lead);
      };
      const roads = front ? [] : spans.filter((q) => q.open).map(roadIn);
      const own = slice(full, job.face, goal[goal.length - 1]!.bx);
      /** 깎을 겉들(곧추선 끝 턱까지)에서 노즈의 길이 닿지 못해 남는 살 */
      const nookIn = (road: readonly Edge[], list: readonly Span[] = spans): Nook[] => {
        const out: Nook[] = [];
        for (const q of front ? pockets.map((o): Pick<Span, 'edges' | 'met' | 'on'> => ({ edges: slice(own, o.from, o.to), met: true })) : list) {
          const e = q.edges[q.edges.length - 1];
          if (q.on && e) {
            // 너머의 겉이 바로 올라가면 그 귀에 노즈가 들어가지 못한다. 658차: 그 귀가 끝에서 조금 더 가 있어도 둥근 살이 이쪽까지 온다
            for (const o of nooks([...q.edges, ...q.on.filter((v) => v.ax > e.bx - d)], true, road, d, fine, sharp)) if (o.z > e.bx + 1e-6 || (o.z > e.bx - 1e-6 && o.w > Math.min(e.ay, e.by) - 1e-5) || (o.z <= e.bx - 1e-6 && o.z + farOf(o.t, d) > e.bx + fine)) out.push(o);
            continue;
          }
          // 앞을 향한 날이 들어가는 쪽의 끝은 그 너머의 벽과 만나는 귀일 수 있다
          if (e) for (const o of nooks(q.met ? q.edges : [...q.edges, lineEdge(e.bx, e.by, e.bx, surface)], !front, road, d, fine, sharp)) out.push(o);
        }
        return out;
      };
      yield;
      // 앞의 가공이 남긴 귀와 견줄 때만. 날의 꼴이 있으면 정말 간 길에서 다시 낸다
      let left = lean && (front || had === null) ? [] : nookIn([...roads.flat(), ...(front ? flip(around) : around)]);
      yield;
      // 앞의 가공이 귀에 남긴 살은 이 노즈도 다 깎지 못한다: 깎는 것은 그 차이다
      const more = (base: number, l: readonly Nook[]): number => l.reduce((most, q) => Math.max(most, base + q.t - left.reduce((v, o) => (Math.hypot(o.z - q.z, o.w - q.w) < 2 * d ? Math.max(v, o.t) : v), 0)), base);
      const thick = had === null ? surface - w0 : front ? 0 : more(had, now.left[p.side]);
      const deepest = pockets.reduce((q, o) => (o.t > q.t ? o : q), { from: 0, to: 0, t: 0 });
      if (finish && thick > p.down + TINY) no('thick', thick, p.down);
      else if (finish && deepest.t > p.down + TINY) no('dip', deepest.from, deepest.to, deepest.t, p.down);
      if (front && !pockets.length) no('no-dip');
      if (!finish && had === null && surface - w0 <= leave + TINY) no('nothing', 2 * Math.abs(whole[0]!.ay), 2 * Math.abs(surface));
      if (!finish && had !== null && !main && !pockets.length) no('nothing', 2 * Math.abs(whole[0]!.ay), 2 * Math.abs(whole[0]!.ay + had));
      if (!finish && had !== null && main && thick - leave > p.down + TINY) no('thick', thick - leave, p.down);
      if (failed()) continue;
      const mm = job.mm ?? 1;
      // 누운 앞날은 날 끝보다 먼저 살에 닿는다: 한 번에 먹는 깊이만큼의 몫을 더 물러난다
      const fore = nosed ? Math.min(safe.z, near + Math.min(lean!.long, p.down / Math.tan((lean!.lead * Math.PI) / 180))) : near;
      /** 노즈의 가운데가 (z, w)인 날 끝으로(앞을 향한 날은 뒤집은 그림의 z) */
      const go = (how: 0 | 1, z: number, w: number): void => to(how, s * (w - t.r), way * (z - t.r));
      const high = surface + gap + t.r;
      const clear = (): void => {
        to(0, s * (surface + gap), steps[steps.length - 1]!.z);
      };
      const home = (): void => {
        clear();
        to(0, s * (surface + gap), fore);
      };
      /** 앞의 노즈가 귀에 더 남긴 살. 들어간 데의 첫 층이 걷는다 */
      let thicker: readonly Nook[] = [];
      /** 이 층까지 오는 살이 그 구간에 있는가(앞의 가공이 남긴 겉에서) */
      const thereIs = (c: number, z0: number, z1: number): boolean => {
        const [p0, p1] = way > 0 ? [z0, z1] : [-z1, -z0];
        if (thicker.some((o) => o.z < p0 + 2 * d && o.z > p1 - 2 * d && formAt(base, o.z) + rest + o.t > c - t.r + TINY)) return true;
        for (let i = 0; i <= 32; i++) {
          const z = p0 + ((p1 - p0) * i) / 32;
          if (formAt(base, z) + rest > c - t.r + TINY && formAt(base, z) - formAt(goal, z) > fine) return true;
        }
        return false;
      };
      /** 들어간 데 하나: 층으로 내려간 뒤 길을 따라간다. top = 거기 살의 겉 */
      const pocket = (round: readonly Edge[], from: number, to1: number, top: number, needs: (c: number, z0: number, z1: number) => boolean): boolean => {
        // 들어간 데에서 나올 때 끝을 만지는 노즈의 가운데는 그 밖에 놓일 수 있다: 노즈만큼 더 가되, 소재의 겉 위로는 가지 않는다
        // 652차: 너머가 앞 물림의 것이면 끝의 바로 위에서 그친다
        const past = beyond && way > 0 && to1 <= goal[goal.length - 1]!.bx + TINY ? 0 : d;
        // 658차: 앞의 노즈가 비탈의 밑에 남긴 둥근 살은 들어간 데의 끝보다 바닥 쪽에서 시작한다. 앞을 향한 날은 그만큼 먼저 내려앉아야 두 날 사이에 봉우리가 남지 않는다
        const start = front ? Math.min(from + now.nose, -goal[goal.length - 1]!.bx) : from;
        const reach1 = under(round, surface + t.r - TINY, start, to1 - past).filter(([p0, p1]) => p0 > to1 && p1 < from);
        if (!reach1.length) return true;
        const line = slice(round, reach1[0]![0], reach1[reach1.length - 1]![1]);
        const all = top + t.r - lowestOn(round, from, to1);
        const n = finish ? 1 : Math.max(1, Math.ceil(all / p.down - 1e-9));
        if (n > 1e4) return false;
        if (n > 1) {
          const got = dive(round, from, to1, { top: top + t.r, by: all / n, n, k: k0, gap, high, needs });
          for (const h of got.hops) go(h.how, h.z, h.w);
          passes += got.passes;
          if (got.hops.length) clear();
        }
        deep = Math.max(deep, finish && had !== null ? Math.max(had, deepest.t) : all / n);
        const above = Math.min(high, line[0]!.ay + gap);
        const ahead = line[0]!.ax + (above - line[0]!.ay) / k0;
        go(0, ahead, high);
        go(0, ahead, above);
        go(1, line[0]!.ax, line[0]!.ay);
        trace(line, s, t.r, steps, mm, way);
        for (const e of front ? flip(line) : line) walked.push(e);
        clear();
        passes++;
        return true;
      };
      to(0, s * (surface + gap), fore);
      let fits = true;
      /** 겉을 따라 정말 간 길 */
      const walked: Edge[] = [];
      if (main) {
        const round = ground === full ? around : ground.some((e) => e.ay === surface) ? roadOver(ground, d) : [];
        for (const q of over) {
          if (!q.open) {
            fits &&= pocket(round, q.edges[0]!.ax, q.edges[q.edges.length - 1]!.bx, had === null ? surface : lowestOn(q.edges, Infinity, -Infinity) + had, () => true);
            if (!fits) break;
            continue;
          }
          const i = spans.indexOf(q);
          const road = i < 0 ? roadIn(q) : roads[i]!;
          const all = had === null ? surface - q.edges[0]!.ay - leave : thick - leave;
          if (!finish && all <= TINY) continue;
          const n = finish ? 1 : had === null ? Math.ceil(all / p.down - 1e-9) : 1;
          if (n * 5 > MANY || road.length > MANY) {
            no('many', n);
            break;
          }
          const by = finish ? thick : all / n;
          for (let j = 1; j < n; j++) {
            const c = surface - by * j + t.r;
            to(0, s * (c - t.r), fore);
            const z = reach(road, c);
            to(1, s * (c - t.r), z - t.r);
            to(0, s * (c + gap - t.r), z + gap - t.r);
            to(0, s * (c + gap - t.r), fore);
          }
          passes += n;
          deep = Math.max(deep, by);
          follow(road, s, t.r, fore, steps, mm);
          for (const e of road) walked.push(e);
          to(0, steps[steps.length - 1]!.x, fore);
        }
      }
      if (!finish || front) {
        thicker = !pockets.length ? [] : main && lean ? nookIn(walked, over) : now.left[p.side];
        for (const q of pockets) fits &&= pocket(around, way > 0 ? q.from : -q.to, way > 0 ? q.to : -q.from, Math.min(surface, highestOn(base, q.from, q.to) + rest + thicker.reduce((v, o) => (o.z < q.from + 2 * d && o.z > q.to - 2 * d ? Math.max(v, o.t) : v), 0)), thereIs);
      }
      if (!fits) no('many', 1e4);
      // 조의 바깥 반지름을 알면, 날의 등과 홀더가 그 위를 지나는 자리는 막지 않는다
      const over1 = (q: TurnMove): boolean => stock.jaw !== undefined && q.x + Math.min(tall, Math.max(0, backAt(lean!, t.r, q.z - wall))) >= stock.jaw + job.clear;
      const back1 = front ? steps.reduce((v, q) => (over1(q) ? v : Math.min(v, q.z)), Infinity) - lean!.hold : Infinity;
      if (back1 < wall - TINY) no('hold', back1, wall);
      if (failed()) continue;
      to(0, steps[steps.length - 1]!.x, steps[steps.length - 1]!.z);
      home();
      skin = finish ? 0 : leave;
      if (lean) {
        yield;
        left = nookIn(walked);
        // 들어간 데만 깎았으면 나머지 겉의 귀는 앞의 가공이 남긴 그대로다
        const dug = (o: Nook): boolean => pockets.some((q) => o.z < q.from + TINY && o.z > q.to - TINY);
        if (!main) left = [...left.filter(dug), ...now.left[p.side].filter((o) => !dug(o))].sort((a, b) => b.z - a.z);
        yield;
      }
      const after = was ? lower(was, own) : own;
      now.goal[p.side] = after;
      const most = left.reduce((v, q) => Math.max(v, q.t), 0);
      // 이 날이 앞의 날만큼 들어가지 못한 데에는 그 가공이 남긴 살이 그대로 있다
      const kept = was && had! > skin + TINY ? between(goal, was, fine).map((q) => ({ from: q.from, to: q.to, t: Math.min(had!, q.t) })) : [];
      const skins = (now.skins[p.side] = [...now.skins[p.side].flatMap((q) => (front ? pockets.some((o) => o.from >= q.from - TINY && o.to <= q.to + TINY) : !between(goal, was!, fine).some((o) => o.from > q.to && o.to < q.from)) ? [] : [q]), ...kept, ...(front && skin > 0 ? pockets.map((q) => ({ from: q.from, to: q.to, t: skin })) : [])]);
      if (!front) {
        now.skin[p.side] = skin;
        now.left[p.side] = left;
        if (inner) now.bore = { edges: withinStock(whole, surface).edges, skin: skin + most };
        else now.nose = d;
      }
      cuts.push({ part: k, steps, passes, deep, skin, left, surface, after, skins, spans: front ? pockets.map((q) => ({ edges: slice(own, q.from, q.to), met: true })) : spans });
      continue;
    } else if (p.kind === 'rough' || p.kind === 'finish') {
      const inner = p.side === 'in';
      const end = ins[ins.length - 1];
      const hole = inner && end ? holeAt(end.z) : 0;
      const surface = inner ? -hole : R;
      const list = inner ? usable(ins, surface) : outs;
      if (inner && end && !hole) no('hole', end.z);
      if (inner && hole && ins.some((q) => q.w > surface + TINY)) no('nothing', -2 * end!.w, 2 * hole);
      else if (!list.length) no('shape');
      if (t.way !== 'chuck') no('hand');
      if (Math.abs(now.front - job.face) > TINY) no('front', now.front, job.face);
      const deepest = list[list.length - 1];
      if (deepest && !inner && deepest.z < wall - TINY) no('grip', deepest.z, wall);
      if (deepest && inner && deepest.z < back - TINY) no('length', deepest.z, back);
      const finish = p.kind === 'finish';
      const tight = list.reduce((q, s) => Math.min(q, s.root), Infinity);
      // 정삭이 끝난 귀에는 노즈의 반지름보다 뾰족한 데가 없다
      if (finish && tight < t.r - TINY) no('nose', t.r, tight, (ROOT - 1) * (t.r - tight));
      if (failed()) continue;
      const leave = finish ? 0 : p.leave;
      if (inner && t.bar > 2 * hole - gap + TINY) no('bar', t.bar, 2 * hole, 2 * hole - gap);
      if (deepest!.root > surface - deepest!.w + TINY) no('corner', deepest!.root, surface - deepest!.w);
      const w0 = list[0]!.w;
      const had = now.skin[p.side];
      const thick = had ?? surface - w0;
      if (finish && thick > p.down + TINY) no('thick', thick, p.down);
      if (!finish && had === null && surface - w0 <= leave + TINY) no('nothing', 2 * Math.abs(w0), 2 * Math.abs(surface));
      if (!finish && had !== null && had <= leave + TINY) no('nothing', 2 * Math.abs(w0), 2 * Math.abs(w0 + had));
      if (!finish && had !== null && had - leave > p.down + TINY) no('thick', had - leave, p.down);
      if (failed()) continue;
      const d = t.r + leave;
      const s = inner ? -1 : 1;
      const road = roadOf(job.face, list, d, gap, surface + gap + t.r);
      const tip = (how: 0 | 1, z: number, w: number): void => to(how, s * (w - t.r), z - t.r);
      to(0, s * (surface + gap), near);
      if (!finish) {
        // 한 번 황삭한 뒤면 길을 한 번 더 따라간다
        const n = had === null ? Math.ceil((surface - w0 - leave) / p.down - 1e-9) : 1;
        if (n * 5 > MANY) {
          no('many', n);
          continue;
        }
        const by = ((had === null ? surface - w0 : had) - leave) / n;
        // 끝 층은 길을 따라가는 것이 깎는다
        for (let i = 1; i < n; i++) {
          const c = surface - by * i + t.r;
          to(0, s * (c - t.r), near);
          const z = reach(road, c);
          tip(1, z, c);
          tip(0, z + gap, c + gap);
          to(0, s * (c + gap - t.r), near);
        }
        [passes, deep] = [n, by];
      } else [passes, deep] = [1, thick];
      const first = road[0]!;
      to(0, s * (first.ay - t.r), Math.max(near, first.ax - t.r));
      if (first.ax - t.r < near - TINY) to(1, s * (first.ay - t.r), first.ax - t.r);
      for (const e of road) {
        const last = steps[steps.length - 1]!;
        const [x, z] = [s * (e.by - t.r), e.bx - t.r];
        if (e.r) steps.push({ how: 1, x, z, arc: { cx: s * (e.cy - t.r), cz: e.cx - t.r, sweep: s * e.sweep } });
        else if (Math.hypot(x - last.x, z - last.z) > TINY) to(1, x, z);
      }
      to(0, steps[steps.length - 1]!.x, near);
      skin = finish ? 0 : leave + (ROOT - 1) * Math.max(0, d - tight);
      now.skin[p.side] = skin;
      if (inner) for (const q of list) now.holes.push({ r: -q.w - skin, full: q.z + skin });
    } else if (p.kind === 'groove' || p.kind === 'part') {
      const cutoff = p.kind === 'part';
      /** 날의 왼쪽(척 쪽) 귀가 갈 처음과 끝 */
      const low = cutoff ? p.z - t.width : p.z;
      const high = cutoff ? low : p.z + p.width - t.width;
      const floor = cutoff ? Math.max(-t.r, holeAt(low) - t.r - gap) : p.dia / 2;
      if (!cutoff && p.width < t.width - TINY) no('narrow', p.width, t.width);
      if (2 * t.r > t.width + TINY) no('nose', t.r, t.width / 2, 0);
      if (low < wall - TINY) no('grip', low, wall);
      if (!cutoff && p.z + p.width > now.front + TINY) no('edge', p.z + p.width, now.front);
      if (cutoff && p.z >= now.front - TINY) no('nothing', p.z, now.front);
      const top = outerIn(low, high + t.width);
      if (!cutoff && floor >= top - TINY) no('nothing', p.dia, 2 * top);
      // 홈의 앞쪽 벽에서 구멍이 가장 굵다
      if (!cutoff && floor <= holeAt(p.z + p.width) + TINY) no('wall', p.z + p.width, p.dia, 2 * holeAt(p.z + p.width));
      if (failed()) continue;
      // 이웃한 자리의 곧은 바닥이 겹쳐야 골이 남지 않는다
      const flat = t.width - 2 * t.r;
      const n = high - low < TINY ? 1 : 1 + Math.ceil((high - low) / Math.max(1e-6, 0.95 * flat) - 1e-9);
      const m = p.q > 0 ? Math.max(1, Math.ceil((top - floor) / p.q - 1e-9)) : 1;
      if (n * m * 4 > MANY) {
        no('many', n * m);
        continue;
      }
      outside();
      for (let i = 0; i < n; i++) {
        const z = n === 1 ? low : low + ((high - low) * i) / (n - 1);
        // 바로 곁에 턱이 있으면 턱의 위까지만 급속으로: 턱의 면을 스치며 내려가고 올라오는 데는 이송으로
        const over = Math.max(top, outerIn(z - gap, z + t.width + gap)) + gap;
        to(0, R + gap, z);
        to(0, over, z);
        for (let j = 1; j <= m; j++) {
          const at = (q: number): number => (q === m ? floor : top - ((top - floor) * q) / m);
          to(1, at(j), z);
          if (j < m) to(0, at(j) + gap, z);
        }
        if (over > top + gap + TINY) to(1, over, z);
        to(0, R + gap, z);
      }
      to(0, R + gap, near);
      [passes, deep] = [n, (top - floor) / m];
      if (cutoff) now.parted = k;
      else now.grooves.push([p.z, p.z + p.width, floor]);
    } else {
      // ── 나사 ──
      const inner = p.side === 'in';
      const s = inner ? -1 : 1;
      const major = p.dia / 2;
      /** 산의 끝(깎기 시작하는 겉)과 골의 w. 안쪽 나사의 호칭 지름은 골이다 */
      const crest = inner ? -major + p.depth : major;
      const root = crest - p.depth;
      const [a, b] = [p.start + p.run, p.z - p.over];
      if (p.z >= p.start - TINY) no('order', p.z, p.start);
      if (!inner && b < wall - TINY) no('grip', b, wall);
      const hole = holeAt(b);
      if (inner && !hole) no('hole', b);
      if (inner && hole && t.bar > 2 * hole - gap + TINY) no('bar', t.bar, 2 * hole, 2 * hole - gap);
      // 앞에서 달려 들어올 자리와 끝에서 빠질 자리에는 골보다 높은 살이 없어야 한다
      const high = inner ? (z0: number, z1: number): number => -Math.min(holeAt(z0), holeAt(z1 - TINY)) : (z0: number, z1: number): number => {
        const g = now.grooves.find(([l, h]) => l <= z0 + TINY && h >= z1 - TINY);
        return g ? g[2] : outerIn(z0, z1);
      };
      // 끝에서는 산보다 높은 턱이 없으면 된다(그 자리에도 나사가 조금 파인다). 앞에서는 골까지 들어간 채 시작하므로 살이 아예 없어야 한다: 나사 날의 반각은 30도쯤이라 골의 깊이만큼 떨어지면 넉넉하다
      if (high(b - p.depth, p.z) > crest + 0.25 * p.depth) no('runout', p.z, p.over);
      if (a < now.front + p.depth - TINY && high(p.start, a + p.depth) > root + TINY) no('lead', a, now.front + p.depth);
      const body = inner ? -hole : outerIn(p.z, p.start);
      if (Math.abs(body - crest) > Math.max(1e-6, 0.25 * p.depth)) no('thick', 2 * Math.abs(body), 2 * Math.abs(crest));
      if (failed()) continue;
      const surface = inner ? -Math.min(holeAt(b), holeAt(p.start)) : outerIn(b, Math.min(a, now.front));
      const free = Math.max(surface, crest) + gap;
      to(0, s * free, near);
      if (Math.abs(a - near) > TINY) to(0, s * free, a);
      for (let i = 1; i <= p.times; i++) {
        const w = crest - p.depth * Math.sqrt(i / p.times);
        to(0, s * w, a);
        to(2, s * w, b);
        to(0, s * free, b);
        to(0, s * free, a);
      }
      to(0, s * free, Math.max(a, near));
      [passes, deep] = [p.times, p.depth * Math.sqrt(1 / p.times)];
    }
    cuts.push({ part: k, steps, passes, deep, skin });
  }
  return whys.length ? { ok: false, whys } : { ok: true, cuts };
}
