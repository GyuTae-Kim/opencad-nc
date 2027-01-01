/**
 * 654차: 밀링에서 부품을 뒤집어 물려 뒷면을 깎는 둘째 글(src/craft-flip.ts) — 뒤집힌 자리, 새 영점, 바이스, 두 글을 이어 깎은 모양. 답은 손셈이다.
 * 표에서 지은 무작위 부품의 글 둘을 따로 짠 작은 기계로 이어 깎아 견준 것은 README 654차 문단에 있다. 화면은 tests/app/flip654.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { holesOf, makeCraft, type CraftJob, type CraftPart } from '../src/craft';
import { checkCraft } from '../src/craft-check';
import type { CraftDraw } from '../src/craft-draw';
import { flipped, planFlip, seeFlip, seeHold, turnJob, turnPart, type FlipAsk, type FlipPlan, type FlipWhy, type Hold } from '../src/craft-flip';
import { planHoles, type HoleJob } from '../src/craft-holes';
import { writeCraft, type CraftHead } from '../src/craft-write';
import { areaOf, segEdge } from '../src/outline';
import type { Edge } from '../src/rest-curve';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const r3 = (v: number): number => Math.round(v * 1e3) / 1e3 + 0;
const MILL = { call: '1', h: null, dia: 10, spin: 2000, feed: 600, plunge: 200 };
const base: CraftPart = { kind: 'pocket', tool: MILL, top: null, floor: 0, down: 5, side: 5, leave: 0, under: 0, way: 'climb', enter: 'plunge', angle: 5, x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, cycle: 'drill', q: 0 };
const part = (p: Partial<CraftPart>): CraftPart => ({ ...base, ...p });
const face = (floor: number): CraftPart => part({ kind: 'face', tool: { ...MILL, call: '9', dia: 50 }, side: 40, floor });
const draw = (d: Partial<CraftDraw>): CraftDraw => ({ loops: [], islands: [], whole: true, tabs: null, stop: true, spots: [], ...d });
const loop = (l: readonly (readonly [number, number, number?])[]): Edge[] => l.map(([ax, ay, bulge = 0], k) => segEdge({ ax, ay, bx: l[(k + 1) % l.length]![0], by: l[(k + 1) % l.length]![1], bulge }));
/** 100 × 60 × 20의 소재, 윗면 Z0, 왼쪽 앞 귀가 원점 */
const first = (...parts: CraftPart[]): CraftJob => ({ stock: { x: 100, y: 60, top: 0, bottom: -20 }, origin: 'corner', safe: 50, gap: 2, clear: 5, parts });
const free: Hold = { way: 'none', grip: 0, under: 99 };
const ask = (job: CraftJob, more: Partial<FlipAsk> = {}): FlipAsk => ({ first: job, axis: 'y', zero: [1, -1], on: 'stock', level: 'rest', thick: 18, safe: 60, hold: { 1: free, 2: free }, ...more });
const planOf = (a: FlipAsk): FlipPlan => ((g) => {
  if (!g.ok) throw new Error(JSON.stringify(g.whys));
  return g.plan;
})(planFlip(a));
const said = (l: readonly FlipWhy[]): unknown[] => l.map((w) => [w.setup, w.part, w.text, ...w.at.map(r3)]);
const head: CraftHead = { dialect: 'fanuc', inch: false, wcs: 'G54', cool: false };
/** 글 하나를 짓고 다시 읽어 깎는다 */
const cut = (job: CraftJob) => {
  const made = run(makeCraft(job));
  if (!made.ok) throw new Error(JSON.stringify(made.whys));
  const text = writeCraft(job, made.cuts, head);
  const nc = parseForView('a.nc', new TextEncoder().encode(text.text), { dialect: 'fanuc', lathe: false }).nc as never;
  const seen = run(checkCraft(job, made.cuts, text, head, nc));
  if (!seen.ok) throw new Error(JSON.stringify(seen));
  return { job, cuts: made.cuts, grid: seen.grid };
};
/** 두 글을 지어 잇는다. wrong = 둘째 글을 일부러 다르게 */
const both = (a: FlipAsk, asked: CraftPart[], wrong: (j: CraftJob) => CraftJob = (j) => j): unknown => {
  const plan = planOf(a);
  const next = turnJob(plan, asked);
  if (!next.ok) return said(next.whys);
  const [one, two] = [cut(a.first), cut(wrong(next.job))];
  const holds = [run(seeHold(plan, 1, one.job, one.cuts, null)), run(seeHold(plan, 2, two.job, two.cuts, one.grid))];
  const shape = run(seeFlip(plan, one, asked, two));
  const bad = [...holds, shape].flatMap((q) => (q.ok ? [] : q.whys));
  if (bad.length) return said(bad);
  return { hold: holds.map((q) => (q.ok ? q.facts : null)!), ...(shape.ok ? shape.facts : ({} as never)) };
};

describe('뒤집힌 자리', () => {
  it('X 둘레면 Y가, Y 둘레면 X가 바뀌고, 영점은 넘긴 뒤의 귀에서 잰다. 높이는 받침 · 완성된 뒷면 · 깎기 전의 뒷면에서', () => {
    const at = (axis: 'x' | 'y', zero: FlipAsk['zero'], level: FlipAsk['level'] = 'rest'): unknown => ((p) => [...flipped(p, 20, 15), p.stock.stock.top, p.stock.stock.bottom, ...p.stock.mid!, ...p.seat].map(r3))(planOf(ask(first(face(-1)), { axis, zero, level })));
    // 두께: 20에서 윗면 1을 깎아 19, 완성 18
    expect([at('y', [1, -1]), at('y', [-1, -1]), at('x', [-1, -1]), at('x', [0, 1]), at('y', [-1, -1], 'done'), at('y', [-1, -1], 'raw')]).toEqual([
      [-20, 15, 19, 0, -50, 30, -1, -1],
      [80, 15, 19, 0, 50, 30, 1, -1],
      [20, 45, 19, 0, 50, 30, -1, 1],
      [-30, -15, 19, 0, 0, -30, 0, -1],
      [80, 15, 1, -18, 50, 30, 1, -1],
      [80, 15, 0, -19, 50, 30, 1, -1],
    ]);
  });
  it('거울에 비치면 바뀌는 것이 모두 바뀐다: 돌린 각 · 볼트 원의 첫 각 · 격자의 줄 · 선의 왼쪽과 오른쪽 · 붙임살의 자리 · 원호. 윤곽은 늘 반시계다', () => {
    const job = first(face(0));
    for (const axis of ['x', 'y'] as const) {
      const plan = planOf(ask(job, { axis, zero: [-1, -1], thick: 20 }));
      const t = (p: Partial<CraftPart>): CraftPart => turnPart(plan, part(p));
      const near = (a: readonly (readonly [number, number])[], b: readonly (readonly [number, number])[]): boolean => a.length === b.length && a.every(([x, y]) => b.some(([u, v]) => Math.hypot(x - u, y - v) < 1e-9));
      const grid: Partial<CraftPart> = { kind: 'grid', x: 20, y: 10, nx: 3, ny: 2, px: 12, py: 7, turn: 25 };
      const bolt: Partial<CraftPart> = { kind: 'bolt', x: 30, y: 20, w: 20, n: 5, start: 17 };
      for (const p of [grid, bolt]) expect(near(holesOf(part(p)).map(([x, y]) => flipped(plan, x, y)), holesOf(t(p)))).toBe(true);
      expect(t({ x: 20, y: 15, turn: 30 })).toMatchObject({ x: axis === 'x' ? 20 : 80, y: axis === 'x' ? 45 : 15, turn: -30 });
      const l = loop([[10, 10], [40, 10, 0.5], [40, 30], [10, 30]]);
      const d = t({ kind: 'cavity', draw: draw({ loops: [l], tabs: { at: [0.1], width: 3, height: 1 } }) }).draw!;
      const same = d.loops[0]!;
      expect([r3(areaOf(same)) === r3(areaOf(l)), areaOf(same) > 0, d.tabs!.at, same.every((e, k) => Math.hypot(e.bx - same[(k + 1) % 4]!.ax, e.by - same[(k + 1) % 4]!.ay) < 1e-9)]).toEqual([true, true, [0.9], true]);
      const arc = same.find((e) => e.r)!;
      expect([arc.cx, arc.cy].map(r3)).toEqual(((e) => flipped(plan, e.cx, e.cy).map(r3))(l.find((e) => e.r)!));
      expect(t({ kind: 'line', draw: draw({ line: { list: [{ edges: [l[0]!], closed: false }], side: 1, more: 0 } }) }).draw!.line).toMatchObject({ side: -1, list: [{ closed: false }] });
    }
  });
  it('소재보다 두껍거나, 뒷면의 살을 걷지 않거나, 높이가 완성 두께와 다르거나, 댈 수 없는 둘레면 짓지 않고 까닭을 준다', () => {
    const no = (a: FlipAsk): unknown => ((g) => (g.ok ? 'ok' : said(g.whys)))(planFlip(a));
    const boss = (floor: number): CraftPart => part({ kind: 'boss', x: 50, y: 30, w: 80, l: 40, floor });
    const two = loop([[10, 10], [30, 10], [30, 30], [10, 30]]);
    const ring = part({ kind: 'outline', floor: -20, draw: draw({ loops: [two, loop([[50, 10], [70, 10], [70, 30], [50, 30]])], whole: false }) });
    expect([no(ask(first(face(-1)), { thick: 19.5 })), no(ask(first(face(-1)), { on: 'outline' })), no(ask(first(boss(-12)), { on: 'outline' })), no(ask(first(ring))), no(ask(first(boss(-20)), { on: 'outline' }))]).toEqual([[[2, -1, 'thin', 19.5, 19]], [[2, -1, 'seat-none']], [[2, -1, 'seat-hidden', 8]], [[1, -1, 'pieces', 2]], 'ok']);
    const plan = planOf(ask(first(face(-1))));
    const turn = (...l: CraftPart[]): unknown => ((g) => (g.ok ? 'ok' : said(g.whys)))(turnJob(plan, l));
    expect([turn(), turn(face(17.5)), turn(face(18.5), face(18))]).toEqual([[[2, -1, 'face', 18, 1]], [[2, 0, 'thick', 17.5, 18]], 'ok']);
  });
});

/** 앞: 윗면 1, 오른쪽 뒤의 포켓(바닥 Z−9). 뒤: 뒷면 1, 왼쪽 앞의 포켓과 앞 포켓의 밑으로 들어간 포켓 */
const front = part({ x: 70, y: 40, w: 30, l: 20, r: 5, floor: -9 });
describe('두 글을 이어 깎은 모양', () => {
  it('앞뒤의 높이가 넣은 모양과 같고, 사이에 남은 가장 얇은 살을 말한다. 둘째 글이 다른 쪽으로 뒤집혔거나 조금만 어긋나도 내지 않는다', () => {
    const a = ask(first(face(-1), front), { hold: { 1: { way: 'y', grip: 8, under: 5 }, 2: { way: 'y', grip: 8, under: 5 } } });
    // 뒤의 포켓: 둘째의 Z 7까지 = 첫 물림의 Z−8 … 앞 포켓의 바닥(−9)과 3 떨어진 데에서는 바닥이 −12
    const asked = [face(18), part({ x: 25, y: 20, w: 30, l: 20, r: 5, floor: 11 }), part({ x: 72, y: 38, w: 16, l: 12, r: 5, floor: 11, tool: { ...MILL, call: '2' } })];
    // 다른 짝은 둥근 귀(반지름 5)끼리 가장 가깝다: 가운데 (60, 35)와 (35, 25)
    const ok = both(a, asked) as { thin: { t: number; one: number; two: number }[]; meets: unknown[]; pieces: number; off: number; spots: number; seat: number; hold: { long: number; high: number; over: number | null; cut: boolean }[] };
    expect([ok.thin.map((q) => [r3(q.t), q.one, q.two]), ok.meets, ok.pieces, ok.off < 2e-3, ok.spots > 1e4, r3(ok.seat) > 0.85 && ok.seat < 0.92]).toEqual([[[3, 1, 2], [r3(Math.hypot(Math.hypot(25, 10) - 10, 3)), 1, 1]], [], 1, true, true, true]);
    expect(ok.hold.map((h) => [r3(h.long), r3(h.high), h.cut, r3(h.over!)])).toEqual([[100, 8, false, 11], [100, 8, false, 10]]);
    const shift = (by: number) => (j: CraftJob): CraftJob => ({ ...j, parts: j.parts.map((p) => (p.kind === 'face' ? p : { ...p, x: p.x + by })) });
    const other = (j: CraftJob): CraftJob => ({ ...j, parts: asked.map((p) => (p.kind === 'face' ? p : { ...p, x: p.x - 100 })) });
    const code = (w: (j: CraftJob) => CraftJob): unknown => (both(a, asked, w) as unknown[][]).map((q) => q[2]);
    expect([code(other), code(shift(0.5)), code((j) => ({ ...j, parts: j.parts.map((p) => (p === j.parts[2] ? { ...p, floor: p.floor - 0.05 } : p)) }))]).toEqual([['over', 'left'], ['over', 'left'], ['over']]);
  });
  it('앞뒤가 만나 뚫리면 그 짝을, 뒷면을 걷다 나뉘면 조각의 수를 말한다', () => {
    const deep = part({ x: 72, y: 38, w: 16, l: 12, r: 5, floor: 6 });
    const a = ask(first(face(-1), front));
    expect((both(a, [face(18), deep]) as { meets: { one: number; two: number }[] }).meets.map((q) => [q.one, q.two])).toEqual([[1, 1]]);
    // 앞에서 둘레를 완성 두께보다 깊이(18.5) 파 두고, 뒷면을 걷으면 테두리에서 떨어진다
    const ring = part({ kind: 'outline', floor: -19.5, draw: draw({ loops: [loop([[20, 15], [80, 15], [80, 45], [20, 45]])], whole: false }) });
    expect((both(ask(first(face(-1), ring)), [face(18)]) as { pieces: number }).pieces).toBe(2);
  });
  it('조: 앞에서 깎은 둘레보다 높이 물면 턱에 걸리고, 둥근 옆은 물 수 없고, 조의 쪽으로 낮게 나가는 가공과 받침 밑을 치는 것을 짚는다', () => {
    const vise = (way: 'x' | 'y', grip: number, under = 5): Hold => ({ way, grip, under });
    const boss = part({ kind: 'boss', x: 50, y: 30, w: 80, l: 40, r: 3, floor: -12 });
    const disc = part({ kind: 'disc', x: 50, y: 30, w: 50, floor: -12 });
    const drill = part({ kind: 'marks', floor: -23, draw: draw({ spots: [[50, 30]] }) });
    const no = (job: CraftJob, one: Hold, two: Hold, asked: CraftPart[] = [face(18)]): unknown => ((g) => (Array.isArray(g) ? g : 'ok'))(both(ask(job, { hold: { 1: one, 2: two } }), asked));
    expect([
      no(first(face(-1), boss), vise('x', 7), vise('x', 11)),
      // 둘레가 첫 물림의 조(바닥에서 9 = Z−11)보다 깊다
      (no(first(face(-1), boss), vise('x', 9), vise('x', 11)) as unknown[][]).map((q) => [...q.slice(0, 3), q[6]]),
      no(first(face(-1), boss), free, vise('x', 12)),
      no(first(face(-1), disc), free, vise('y', 8)),
      no(first(face(-1), drill), free, free),
      no(first(face(-1), drill), vise('x', 8, 2), free),
      // 뒷면의 바깥 둘레를 조보다 낮게
      (no(first(face(-1)), free, vise('x', 8), [face(18), part({ ...boss, floor: 5 })]) as unknown[][]).map((q) => [...q.slice(0, 3), q[6]]),
    ]).toEqual(['ok', [[1, 1, 'jaw', -11]], [[2, -1, 'step', 12, 11]], [[2, -1, 'flat']], 'ok', [[1, 1, 'under', 3, 2]], [[2, 1, 'jaw', 8]]]);
    // 조가 물린 부품(19)보다 높으면 윗면 깎기가 조를 친다. 안전 높이가 그 조보다 낮으면 그것도
    expect((no(first(face(-1)), free, vise('x', 19.5)) as unknown[][]).map((q) => q.slice(0, 5)).slice(0, 1)).toEqual([[2, -1, 'grip', 19.5, 19]]);
    expect((both(ask(first(face(-1)), { safe: 25, hold: { 1: free, 2: vise('x', 30) } }), [face(18)]) as unknown[][]).slice(0, 2)).toEqual([[2, -1, 'grip', 30, 19], [2, -1, 'jaw-safe', 25, 30]]);
  });
  it('뒷면의 자리는 앞에서 뚫은 구멍과 같은 축이어야 하고, 막힌 구멍이 반대쪽 포켓으로 뚫리면 내지 않는다', () => {
    const bit = (call: string, dia: number) => ({ call, h: null, dia, spin: 1000, plunge: 100 });
    const plan = (j: Partial<HoleJob>): CraftPart[] => ((g) => {
      if (!g.ok) throw new Error(JSON.stringify(g.whys));
      return g.ops.map((o) => o.part);
    })(planHoles({ top: -1, bottom: -20, over: 1, spare: 0, under: 99, mm: 1, sets: [], tools: { center: null, drills: [{ ...bit('3', 8), point: 118, q: null }], mills: [{ ...bit('4', 14), bore: 14, feed: 0, side: 0, down: 0, angle: 0 }], taps: [] }, ...j }));
    const set = { kind: 'drill' as const, dia: 8, depth: null, thread: null, bore: null, mark: null };
    const thru = plan({ sets: [{ ...set, spots: [[25, 20]], end: 'thru' }] });
    const seat = (x: number): CraftPart[] => plan({ top: 18, bottom: 0, sets: [{ ...set, spots: [[x, 20]], end: 'thru', made: true, bore: { dia: 14, depth: 5 } }] });
    const blind = (depth: number): CraftPart[] => plan({ top: 18, bottom: 0, sets: [{ ...set, spots: [[70, 40]], end: 'blind', depth }] });
    const a = ask(first(face(-1), front, ...thru));
    const meets = (q: unknown): unknown => (Array.isArray(q) ? q : (q as { meets: unknown[] }).meets);
    // 드릴의 끝은 온 지름보다 4 ÷ tan 59° = 2.403 더 간다: 앞 포켓의 바닥(Z−9 = 둘째의 Z8)까지 10
    expect([meets(both(a, [face(18), ...seat(25)])), meets(both(a, [face(18), ...seat(25.2)])), meets(both(a, [face(18), ...blind(7)])), meets(both(a, [face(18), ...blind(8)]))]).toEqual([[], [[2, 1, 'axis', 25.2, 20, 0.2]], [], [[2, 1, 'open', 70, 40]]]);
  });
});

