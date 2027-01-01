/**
 * 651차: 지은 선반의 글을 다시 읽은 길에서, 날의 두 변과 홀더가 살 · 척에 닿는가(순수 셈. 부르는 쪽은 craft-turn-check.ts).
 *
 * 길을 지은 셈(craft-flank.ts)은 쓰지 않는다. 읽은 이동을 짧은 선분으로 나누어 봉을 노즈로만 깎아 가며(sim/turn.ts), 선분마다 그때 남아 있는 살과 날의 아랫선을 견준다.
 *
 * | 보는 것 | 어떻게 |
 * |---|---|
 * | 뒷날(flank) | 노즈에 접하는 점에서 쓸 수 있는 길이까지는 뒷날의 각(띄울 각은 빼지 않은 것)의 선, 그 위는 홀더가 있는 것으로 본 수평선. 노즈가 걷은 뒤에도 그 선보다 높은 살이 있으면 등으로 문지르는 것이다 |
 * | 앞날(lead) | 앞날이 누웠을 때만. 이송에서는 그려진 겉을, 급속에서는 남은 살을 앞날의 선이 파고드는가 |
 * | 척(grip) | 누운 앞날의 끝과, 앞을 향한 날의 홀더가 조의 앞면(여유까지)을 넘는가. 652차: 조의 높이를 알면 넘은 데가 조보다 낮은가 |
 *
 * 뒷날 쪽으로 가는 이동(물러나는 것)은 걷기 앞의 살과 견준다: 노즈보다 등이 먼저 닿는다.
 *
 * 일의 양: 선분 수 × 뒷날의 길이에 든 토막 수. 홀더의 수평선은 앞의 살의 가장 높은 데를 기억해 두고 견준다.
 */
import { formAt } from './craft-form';
import { flip, type Lean } from './craft-flank';
import { MOVE_ARC, MOVE_FEED, MOVE_RAPID } from './model';
import type { Edge } from './rest-curve';
import { eachChord, type SimMoves } from './sim/engine';
import { TurnEngine, type TurnInput, type TurnTool } from './sim/turn';
import { FAR, SKIN_CUT, type Slab, type TurnSolid } from './sim/turn-solid';

interface FlankBlock {
  part: number;
  /** 이동의 처음 */
  from: number;
  lean: (Lean & { out: number }) | null;
  r: number;
  inner: boolean;
  front: boolean;
  /** 그려진 겉 */
  bare: readonly Edge[];
}
interface FlankAsk {
  moves: SimMoves;
  threads: readonly number[];
  tools: { number: number; tool: TurnTool }[];
  stock: TurnInput['stock'];
  blocks: readonly FlankBlock[];
  /** 조의 앞면(여유까지) */
  jaw: number;
  /** 652차: 조의 바깥 반지름(여유까지). 알면 앞을 향한 날의 홀더가 그 위를 지나는지 본다 */
  top?: number;
  tol: number;
  inch: boolean;
}
interface FlankHit {
  what: 'flank' | 'lead' | 'grip';
  part: number;
  move: number;
  depth: number;
}
const RAD = Math.PI / 180;

/** 꺾은선(z가 커지는 차례) 위로 살이 올라온 가장 큰 높이 */
function risen(line: readonly (readonly [number, number])[], tops: (from: number, to: number, use: (z: number, w: number) => void) => void): number {
  let most = 0;
  for (let k = 0; k + 1 < line.length; k++) {
    const [[z0, w0], [z1, w1]] = [line[k]!, line[k + 1]!];
    if (z1 - z0 < 1e-9) continue;
    tops(z0, z1, (z, w) => void (most = Math.max(most, w - w0 - ((w1 - w0) * (z - z0)) / (z1 - z0))));
  }
  return most;
}

export function* flankHit(a: FlankAsk): Generator<void, FlankHit | null> {
  const { moves: m, tol } = a;
  // ── 선분으로 ──
  const points: number[] = [m.points[0]!, m.points[1]!, m.points[2]!];
  const of: number[] = [];
  const first = new Int32Array(m.count + 1);
  for (let i = 0; i < m.count; i++) {
    first[i] = of.length;
    if (m.kind[i] === MOVE_ARC)
      eachChord(m, i, 1, tol / 8, (_ax, _ay, _az, x, y, z) => {
        points.push(x, y, z);
        of.push(i);
      });
    else {
      points.push(m.points[i * 3 + 3]!, m.points[i * 3 + 4]!, m.points[i * 3 + 5]!);
      of.push(i);
    }
    if (i % 1024 === 1023) yield;
  }
  first[m.count] = of.length;
  const n = of.length;
  const engine = new TurnEngine(
    {
      moves: { count: n, kind: Uint8Array.from(of, (i) => (m.kind[i] === MOVE_ARC ? MOVE_FEED : m.kind[i]!)), points: Float64Array.from(points), tool: Int32Array.from(of, (i) => m.tool[i]!), flags: Uint16Array.from(of, (i) => m.flags[i]!), arc: new Int32Array(n).fill(-1), arcCenter: new Float64Array(0), arcPlane: new Uint8Array(0), arcSweep: new Float64Array(0), ...(m.entry ? { entry: true } : {}) },
      speed: new Float32Array(n).fill(1),
      feed: new Float32Array(n),
      jobs: Int32Array.of(0),
      threads: Int32Array.from(a.threads, (i) => first[i]!),
      tools: a.tools,
      stock: a.stock,
      guess: false,
      comp: null,
      tol: tol / 4,
      plain: true,
    },
    a.inch,
  );
  const last = a.blocks.reduce((q, b, k) => (b.lean ? k : q), -1);
  let b = -1;
  /** 홀더의 수평선: 여기부터 앞의 살의 가장 높은 데. 살은 줄기만 하므로 묵은 값도 그보다 낮지 않다 */
  let roof = { z: Infinity, w: -Infinity };
  for (let c = 0; c < n; c++) {
    if (c % 512 === 511) yield;
    const i = of[c]!;
    while (b + 1 < a.blocks.length && a.blocks[b + 1]!.from <= i) {
      b++;
      roof = { z: Infinity, w: -Infinity };
      if (b > last) return null;
    }
    const q = a.blocks[b];
    const { lean } = q ?? {};
    if (!q || !lean) {
      engine.advance({ move: c + 1, frac: 0 });
      continue;
    }
    const { r } = q;
    const way = q.front ? -1 : 1;
    const s = q.inner ? -1 : 1;
    const at = (k: number): number => points[c * 3 + k]!;
    const [z0, w0, z1, w1] = [way * at(2) + r, s * at(0) + r, way * at(5) + r, s * at(3) + r];
    const rapid = m.kind[i] === MOVE_RAPID;
    const no = (what: FlankHit['what'], depth: number): FlankHit => ({ what, part: q.part, move: i, depth });
    const solid: TurnSolid = engine.solid;
    /** 그때 남아 있는 살의 겉: 토막마다 두 끝(from ~ to에서 자른 것) */
    const tops = (from: number, to: number, use: (z: number, w: number) => void): void => {
      for (let x: Slab | null = solid.find(way > 0 ? from + 1e-9 : -from - 1e-9); x; x = way > 0 ? x.next : x.prev) {
        const [lo, hi] = way > 0 ? [x.z0, x.z1] : [-x.z1, -x.z0];
        if (lo >= to) return;
        if (hi <= from || !x.iv.length) continue;
        const l = x.iv.length;
        const [p, v] = q.inner ? [-x.iv[0]!, -x.iv[1]!] : [x.iv[l - 2]!, x.iv[l - 1]!];
        const edge = (z: number): number => p + ((v - p) * (way * z - x.z0)) / (x.z1 - x.z0);
        const [f, t] = [Math.max(lo, from), Math.min(hi, to)];
        use(f, edge(f));
        use(t, edge(t));
      }
    };
    const [sin, cos] = [Math.sin(lean.trail * RAD), Math.cos(lean.trail * RAD)];
    const touch = r * sin;
    const end = touch + lean.long * cos;
    /** 뒷날의 아랫선. 물러나는 이동이면 접하는 점이 지난 길부터 */
    const behind = (): (readonly [number, number])[] => [...(z1 > z0 ? [[z0 + touch, w0 - r * cos] as const] : []), [z1 + touch, w1 - r * cos], [z1 + end, w1 - r * cos + lean.long * sin]];
    const roofed = (): number => {
      // 안쪽의 바는 날의 바로 뒤에서 시작한다
      const high = q.inner ? Math.min(w1 - r + lean.out, w1 - r * cos + lean.long * sin) : w1 - r * cos + lean.long * sin;
      const from = (z1 > z0 ? z0 : z1) + (q.inner && lean.out < lean.long * sin ? touch : end);
      const far = q.front ? z1 + lean.hold - r : Infinity;
      if (high >= (q.inner ? 0 : a.stock.outer) || far <= from) return 0;
      const look = (p: number, t: number): number => {
        let most = -Infinity;
        tops(p, t, (_, w) => void (most = Math.max(most, w)));
        return most;
      };
      if (q.front) return look(from, far) - high;
      if (from < roof.z) roof = { z: from, w: Math.max(roof.w, look(from, roof.z)) };
      if (roof.w > high + tol) roof = { z: from, w: look(from, Infinity) };
      return roof.w - high;
    };
    const hit = (): number => Math.max(risen(behind(), tops) * cos, w1 < w0 || z1 > z0 ? roofed() : 0);
    if (z1 > z0 + 1e-12) {
      const depth = hit();
      if (depth > tol) return no('flank', depth);
    }
    // ── 앞날 ──
    let lined: (readonly [number, number])[] = [];
    if (lean.lead < 90) {
      const [u, v] = [Math.sin(lean.lead * RAD), Math.cos(lean.lead * RAD)];
      lined = [[z1 - r * u - lean.long * v, w1 - r * v + lean.long * u], [z1 - r * u, w1 - r * v], ...(z1 < z0 ? [[z0 - r * u, w0 - r * v] as const] : [])];
      const own = way > 0 ? q.bare : flip(q.bare);
      const depth = risen(lined, rapid ? tops : (from, to, use) => {
        const [f, t] = [Math.min(own[0]!.ax, to), Math.max(own[own.length - 1]!.bx, from)];
        if (f - t < 1e-6) return;
        for (let k = 0; k <= 16; k++) ((z) => use(z, formAt(own, z)))(t + 1e-7 + ((f - t - 2e-7) * k) / 16);
        for (const e of own) if (e.ax < f && e.ax > t) use(e.ax, Math.max(e.ay, formAt(own, e.ax)));
      }) * v;
      if (depth > tol) return no(rapid ? 'flank' : 'lead', depth);
      if (way > 0 && lined[0]![0] < a.jaw - tol && Math.min(w0, w1) - r < a.stock.outer) return no('grip', a.jaw - lined[0]![0]);
    }
    if (q.front && at(5) - lean.hold < a.jaw - tol) {
      // 조의 앞면 너머로 들어간 가장 낮은 데: 뒷날의 선이나 홀더의 밑
      const z = Math.max(-a.jaw, z1 - r);
      const low = Math.min(w1 - r * cos + lean.long * sin, z <= z1 + touch ? w1 - Math.sqrt(Math.max(0, r * r - (z - z1) ** 2)) : w1 - r * cos + ((z - z1 - touch) * sin) / cos);
      if (a.top === undefined || low < a.top - tol) return no('grip', a.jaw - at(5) + lean.hold);
    }
    engine.advance({ move: c + 1, frac: 0 });
    // 누운 앞날은 노즈가 닿지 않은 데까지 깎는다
    if (lined.length && !rapid) {
      const l = way > 0 ? lined : lined.map(([z, w]) => [-z, w] as const).reverse();
      solid.carve({ z: l.map((o) => o[0]), a: l.map((o) => (q.inner ? -FAR : o[1])), b: l.map((o) => (q.inner ? -o[1] : FAR)) }, SKIN_CUT);
    }
    if (z1 <= z0 + 1e-12 && (w1 < w0 - 1e-12 || rapid)) {
      const depth = hit();
      if (depth > tol) return no('flank', depth);
    }
  }
  return null;
}
