/**
 * 659차: 지은 밀링 글이 물린 것(바이스의 조 · 클램프)에 닿는가, 자루와 홀더가 소재에 닿는가(순수 셈). 글은 craft-write.ts, 다시 읽은 것과 견주기는 craft-check.ts, 화면은 src/app/craft-hold-ui.ts다.
 *
 * 다시 읽은 글의 모든 이동(급속 · 이송 · 원호 · 구멍 사이클)을 깎기 탭의 「고정구」와 같은 셈(sim/fixture.ts)으로 본다: 공구의 날 · 자루 · 홀더가 쓸고 간 자리와 네모의 윗면 사이의 거리를 식으로 낸다.
 * 이동을 점으로 나누지 않으므로 긴 급속 하나가 얇은 클램프를 지나는 것도 놓치지 않는다.
 *
 * | 넣는 것 | 보는 법 |
 * |---|---|
 * | 바이스의 조 | 무는 옆의 바깥. 폭 · 가운데 · 두께를 넣지 않은 쪽으로는 끝없이 이어진 것으로 본다(닿는 것을 닿지 않는다고 하지 않는 쪽) |
 * | 클램프(네모 여럿) | 윗면 아래로는 모두 찬 것으로 본다. 두 귀를 거꾸로 넣어도 같다 |
 * | 공구의 자루 · 홀더 | 날의 길이와 자루의 지름, 공구 끝에서 홀더까지와 홀더의 지름을 둘 다 넣은 것만 |
 *
 * **넣지 않은 것**은 보지 않고, 무엇을 보지 않았는지 준다(gaps). 앱은 치수를 짐작하지 않는다. 닿지 않는다는 답은 넣은 것에 대한 답이다.
 *
 * 안전 높이가 물린 것의 윗면보다 높지 않으면 길을 보기 앞에 그만둔다(low): 가공 사이의 급속과 공구를 갈고 내려오는 급속이 그 높이로 간다.
 * 기계 끝까지 올린 높이에서 옆으로 가는 이동은 높이를 모르므로 보지 않는다(lifted = 그 수).
 *
 * 자루와 홀더가 소재에 닿는지는 소재를 처음부터 깎아 보는 엔진(sim/engine.ts)으로 본다. 둘째 물림이면 첫 물림에서 끝까지 잘라 낸 데를 비운 소재에서 시작한다(from).
 *
 * 일의 양: 이동 수 × 덩이(셋까지) × 네모의 수. 가장 가까운 거리는 1 mm 안에서 시작해 다섯 배씩 넓혀 가며 처음 나온 것이라, 먼 이동은 상자끼리만 견준다.
 */
import { stockShape, type CraftJob } from './craft';
import { toolsOf, type CraftDoc } from './craft-check';
import type { CraftText } from './craft-write';
import { MOVE_RAPID } from './model';
import { SimEngine, type SimMoves } from './sim/engine';
import { fixtureHits, type FixturePiece, type FixtureRow } from './sim/fixture';
import { HeightGrid, gridFor } from './sim/grid';
import type { SimBox } from './sim/setup';
import { bodySeen, prepareTool, toolBodies, type SimTool } from './sim/tool';

type Num = number | null;
/** 그 물림의 좌표로 적은 바이스의 두 조 */
export interface Jaws {
  /** 무는 쪽: 0 = X(왼쪽과 오른쪽 옆), 1 = Y(앞과 뒤 옆) */
  axis: 0 | 1;
  /** 무는 두 옆의 자리 */
  sides: readonly [number, number];
  /** 조의 윗면의 Z */
  top: Num;
  /** 무는 옆을 따라 잰 조의 폭과 그 가운데의 자리, 무는 옆에서 바깥으로 잰 두께 */
  wide: Num;
  mid: Num;
  thick: Num;
}
export interface Clamp {
  x0: Num;
  y0: Num;
  x1: Num;
  y1: Num;
  /** 가장 높은 데(볼트의 머리까지)의 Z */
  top: Num;
}
/** 공구의 날 위쪽(넣은 것만) */
export interface ToolBody {
  call: string;
  flute: Num;
  shank: Num;
  out: Num;
  holder: Num;
}
export interface HoldAsk {
  jaws: Jaws | null;
  clamps: readonly Clamp[];
  bodies: readonly ToolBody[];
  /** 물린 것에서 떼어 둘 여유(없으면 가장 가까운 거리만 말한다) */
  spare: Num;
}
/** 물린 것의 번호: 0 = 바이스의 조, n = n번 클램프 */
type HoldItem = number;
/** 보지 않은 것 */
export type HoldGap = { what: 'none' } | { what: 'jaw' } | { what: 'place' | 'top'; clamp: number } | { what: 'shank' | 'holder'; call: string } | { what: 'small'; call: string };
/** 0 날, 1 자루, 2 홀더 */
type Lump = 0 | 1 | 2;
interface Spot {
  /** 몇째 가공의 줄인가 */
  part: number;
  call: string;
  lump: Lump;
  rapid: boolean;
  x: number;
  y: number;
}
export interface HoldHit extends Spot {
  item: HoldItem;
  /** 윗면보다 내려간 깊이와, 옆으로 비키면 되는 폭(축이 위로 지나면 0) */
  deep: number;
  side: number;
}
interface HoldNear extends Spot {
  item: HoldItem;
  gap: number;
}
/** 자루나 홀더가 소재에 닿은 데 */
interface HoldRub extends Spot {
  deep: number;
}
export interface HoldSeen {
  /** 넣은 조의 폭과 가운데가 소재의 옆을 비켜나 있다: 물 수 없다 */
  loose: boolean;
  /** 안전 높이가 그 윗면보다 높지 않은 것과 가장 높은 윗면 */
  low: { item: HoldItem; top: number } | null;
  hits: HoldHit[];
  near: HoldNear | null;
  rubs: HoldRub[];
  gaps: HoldGap[];
  lifted: number;
}

/** 끝을 넣지 않은 쪽으로 이만큼 이어진 것으로 본다(mm) */
const FAR = 1e4;
const sorted = (a: number, b: number): [number, number] => (a < b ? [a, b] : [b, a]);
/** 조 둘의 네모. 넣지 않은 쪽으로는 끝없이 */
export function jawBoxes(j: Jaws, far: number): SimBox[] {
  const along = j.wide !== null && j.mid !== null ? [j.mid - j.wide / 2, j.mid + j.wide / 2] : [-far, far];
  const thick = j.thick ?? far;
  return [[j.sides[0] - thick, j.sides[0]], [j.sides[1], j.sides[1] + thick]].map((across) => {
    const [x, y] = j.axis ? [along, across] : [across, along];
    return { min: [x[0]!, y[0]!, -far], max: [x[1]!, y[1]!, j.top!] };
  });
}
const placed = (c: Clamp): c is { [K in keyof Clamp]: number } => [c.x0, c.y0, c.x1, c.y1, c.top].every((v) => v !== null);
/** 볼 네모들과 그 번호 */
function holdPieces(ask: Pick<HoldAsk, 'jaws' | 'clamps'>, mm: number): FixturePiece[] {
  const put = (item: number, box: SimBox): FixturePiece => ({ item, box, of: 0, frame: null });
  return [
    ...(ask.jaws && ask.jaws.top !== null ? jawBoxes(ask.jaws, FAR / mm).map((b) => put(0, b)) : []),
    ...ask.clamps.flatMap((c, k) => {
      if (!placed(c)) return [];
      const [[x0, x1], [y0, y1]] = [sorted(c.x0, c.x1), sorted(c.y0, c.y1)];
      return [put(k + 1, { min: [x0, y0, -FAR / mm], max: [x1, y1, c.top] })];
    }),
  ];
}
/** 넣지 않아 보지 않는 것들 */
function holdGaps(job: CraftJob, ask: HoldAsk): HoldGap[] {
  const calls = [...new Set(job.parts.map((p) => p.tool.call))];
  const body = (call: string): ToolBody | undefined => ask.bodies.find((b) => b.call === call);
  return [
    ...(!ask.jaws && !ask.clamps.length ? [{ what: 'none' } as const] : []),
    ...(ask.jaws && ask.jaws.top === null ? [{ what: 'jaw' } as const] : []),
    ...ask.clamps.flatMap((c, k): HoldGap[] => (placed(c) ? [] : [{ what: [c.x0, c.y0, c.x1, c.y1].some((v) => v === null) ? 'place' : 'top', clamp: k + 1 }])),
    ...calls.flatMap((call): HoldGap[] => ((b) => [...(b?.flute && b.shank ? [] : [{ what: 'shank', call } as const]), ...(b?.out && b.holder ? [] : [{ what: 'holder', call } as const])])(body(call))),
  ];
}

/** from = 둘째 물림이면 첫 물림이 끝까지 잘라 낸 데를 비운 소재(격자의 마디마다의 높이) */
export function* seeFixtures(job: CraftJob, made: CraftText, now: CraftDoc, ask: HoldAsk, from: Float32Array | null = null): Generator<void, HoldSeen> {
  const mm = job.mm ?? 1;
  const tol = 0.01 / mm;
  const m = now.moves;
  const gaps = holdGaps(job, ask);
  const pieces = holdPieces(ask, mm);
  const out: HoldSeen = { loose: false, low: null, hits: [], near: null, rubs: [], gaps, lifted: 0 };
  for (const { item, box } of pieces) if (box!.max[2] >= job.safe - tol && (!out.low || box!.max[2] > out.low.top)) out.low = { item, top: box!.max[2] };
  const s = stockShape(job);
  if (ask.jaws && ask.jaws.wide !== null && ask.jaws.mid !== null) {
    const [at, half] = ask.jaws.axis ? [s.x, s.hx] : [s.y, s.hy];
    out.loose = Math.abs(ask.jaws.mid - at) > half + ask.jaws.wide / 2 - tol;
  }
  if (out.low || out.loose) return out;
  const moves: SimMoves = { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: now.arcs.center, arcPlane: now.arcs.plane, arcSweep: now.arcs.sweep, entry: true };
  const tools = toolsOf(job, made, m);
  /** neck = 위에서 보이는 굵기로(T홈 커터는 목). 물린 것에는 온 머리로 본다 */
  const shapeOf = (n: number, neck: boolean): SimTool => {
    const t = tools.get(n)!;
    const b = ask.bodies.find((q) => q.call === t.call);
    const own = { ...(b?.flute && b.shank ? { fluteLen: b.flute, shankDia: b.shank } : {}), ...(b?.out && b.holder ? { holderAt: b.out, holderDia: b.holder } : {}) };
    return { kind: t.cone ? 'drill' : t.ball ? 'ball' : t.nose ? 'bull' : 'flat', diameter: neck ? (t.shank ?? t.dia) : t.dia, corner: t.nose ?? 0, angle: t.cone?.point ?? 118, tip: t.cone?.tip ?? 0, ...own };
  };
  const partAt = (line: number): number => (made.blocks.find((b) => line < b.to) ?? made.blocks[made.blocks.length - 1]!).part;
  const spot = (r: { line: number; tool: number; rapid: boolean }, lump: Lump, x: number, y: number): Spot => ({ part: partAt(r.line), call: tools.get(r.tool)!.call, lump, rapid: r.rapid, x, y });

  // ── 물린 것 ──
  if (pieces.length) {
    const list = [...tools.keys()].map((number) => ({ number, tool: shapeOf(number, false) }));
    const run = function* (clear: number): Generator<void, FixtureRow[]> {
      const g = fixtureHits({ moves, line: m.line, faces: null, views: [{ id: 0, back: null, pieces: pieces.map((_, k) => k) }], pieces, tools: list, defaultTool: list[0]!.tool, tol, clear });
      for (let s = g.next(); ; s = g.next()) {
        if (s.done) {
          out.lifted = s.value.high;
          return s.value.rows;
        }
        yield;
      }
    };
    let rows: FixtureRow[] = [];
    for (let clear = Math.max(ask.spare ?? 0, 1 / mm) + tol; !rows.length && clear < (5 * FAR) / mm; clear *= 5) rows = yield* run(clear);
    const own = new Map<string, HoldHit>();
    for (const r of rows) {
      if (!r.touch) {
        if (!out.near || r.gap < out.near.gap) out.near = { ...spot(r, r.part, r.at[0], r.at[1]), item: r.item, gap: r.gap };
        continue;
      }
      const hit: HoldHit = { ...spot(r, r.part, r.at[0], r.at[1]), item: r.item, deep: r.depth, side: r.side };
      const key = `${hit.part} ${hit.lump} ${hit.item}`;
      const was = own.get(key);
      if (!was || hit.deep > was.deep) own.set(key, hit);
    }
    out.hits = [...own.values()].sort((a, b) => a.part - b.part || a.lump - b.lump || b.deep - a.deep);
  }

  // ── 자루와 홀더가 소재에 ──
  const thick = [...tools.keys()].filter((n) => toolBodies(shapeOf(n, true)).length);
  if (!thick.length) return out;
  const grid = new HeightGrid(gridFor({ min: [s.x - s.hx, s.y - s.hy, job.stock.bottom], max: [s.x + s.hx, s.y + s.hy, job.stock.top] }, 512));
  if (from?.length === grid.h.length) grid.restore({ h: from, mark: new Uint8Array(from.length) });
  const cell = Math.max(grid.spec.dx, grid.spec.dy);
  for (const n of thick) if (toolBodies(shapeOf(n, true)).some((b) => !bodySeen(b.r, cell))) gaps.push({ what: 'small', call: tools.get(n)!.call });
  const engine = new SimEngine(moves, grid, (n) => prepareTool(shapeOf(n, true)), { rapidTol: tol, maxCheckpoints: 1, checkpointWork: Infinity });
  while (!engine.advance({ move: m.count, frac: 0 }, 8)) yield;
  const rubs = new Map<string, HoldRub>();
  for (const q of engine.hits) {
    if (q.depth <= tol) continue;
    const at = Math.max(0, q.move);
    const rub: HoldRub = { ...spot({ line: m.line[at]!, tool: m.tool[at]!, rapid: m.kind[at] === MOVE_RAPID }, (q.part + 1) as Lump, q.x, q.y), deep: q.depth };
    const key = `${rub.part} ${rub.lump}`;
    const was = rubs.get(key);
    if (!was || rub.deep > was.deep) rubs.set(key, rub);
  }
  out.rubs = [...rubs.values()];
  return out;
}

/** 글의 머리에 적을 줄: 본 것과 보지 않은 것(컨트롤러 화면에 나오는 글자만). 공구는 T 번호로 적지 않는다: 깎기 탭이 그 공구의 설명으로 읽는다 */
export function holdHead(job: CraftJob, ask: HoldAsk): string[] {
  const num = (v: number): string => String(Number(v.toFixed((job.mm ?? 1) > 1 ? 4 : 3)) + 0);
  const { jaws, clamps } = ask;
  const gaps = holdGaps(job, ask);
  const calls = (what: HoldGap['what']): string[] => gaps.flatMap((g) => (g.what === what && 'call' in g ? [g.call] : []));
  /** 공구가 많으면 여러 줄로 나눈다 */
  const rows = (name: string, l: readonly string[]): string[] => Array.from({ length: Math.ceil(l.length / 6) }, (_, k) => `NOT CHECKED - ${name} OF TOOL ${l.slice(k * 6, k * 6 + 6).join(' ')}`);
  return [
    ...(jaws && jaws.top !== null ? [`CHECKED - VISE JAWS ON ${jaws.axis ? 'Y' : 'X'} SIDES TOP Z${num(jaws.top)}`] : []),
    ...clamps.flatMap((c, k) => (placed(c) ? [`CHECKED - CLAMP ${k + 1} X${num(Math.min(c.x0, c.x1))} Y${num(Math.min(c.y0, c.y1))} TO X${num(Math.max(c.x0, c.x1))} Y${num(Math.max(c.y0, c.y1))} TOP Z${num(c.top)}`] : [])),
    ...gaps.flatMap((g) => (g.what === 'none' ? ['NOT CHECKED - VISE AND CLAMPS'] : g.what === 'jaw' ? ['NOT CHECKED - VISE, JAW HEIGHT NOT GIVEN'] : g.what === 'top' ? [`NOT CHECKED - CLAMP ${g.clamp}, HEIGHT NOT GIVEN`] : g.what === 'place' ? [`NOT CHECKED - CLAMP ${g.clamp}, PLACE NOT GIVEN`] : [])),
    ...rows('SHANK', calls('shank')),
    ...rows('HOLDER', calls('holder')),
  ];
}
