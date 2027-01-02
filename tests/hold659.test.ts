/**
 * 659차: 물린 것에 닿는가(src/craft-hold.ts) — 안전 높이 · 날과 자루와 홀더 · 바이스의 조의 크기 · 넣지 않은 것, 뒤집은 물림에서 첫 물림이 남긴 모양(src/craft-flip.ts goneOf · seeHold), 고리 모양의 홈과 트인 끝의 여유(src/craft-slot.ts). 답은 손셈이다.
 * 무작위 물림을 앱 밖의 작은 기계로 옮겨 가며 거리를 잰 것은 README 659차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { makeCraft, type CraftJob, type CraftPart, type CraftTool } from '../src/craft';
import { checkCraft, type CraftDoc } from '../src/craft-check';
import { goneOf, leftOver, planFlip, seeFlip, seeHold, turnJob, type FlipAsk, type Hold } from '../src/craft-flip';
import { holdHead, seeFixtures, type Clamp, type HoldAsk, type Jaws, type ToolBody } from '../src/craft-hold';
import { ringLine, type SlotDraw } from '../src/craft-slot';
import { writeCraft, type CraftDialect } from '../src/craft-write';
import { arcEdge, lineEdge, type Edge } from '../src/rest-curve';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const r2 = (v: number): number => Math.round(v * 100) / 100 + 0;
const BLANK = { down: 5, side: 3, leave: 0, under: 0, way: 'climb', enter: 'plunge', angle: 5, x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, q: 0, cycle: 'drill', top: null } as const;
const mill = (call: string, dia: number, more: Partial<CraftTool> = {}): CraftTool => ({ call, h: null, dia, spin: 3000, feed: 300, plunge: 100, ...more });
const jobOf = (...parts: CraftPart[]): CraftJob => ({ stock: { x: 100, y: 60, top: 0, bottom: -20 }, origin: 'corner', safe: 30, gap: 1, clear: 2, mm: 1, parts });
/** X20 Y30에 지름 10, 깊이 15 */
const hole: CraftPart = { ...BLANK, kind: 'marks', tool: mill('1', 10), floor: -15, draw: { loops: [], islands: [], whole: true, tabs: null, stop: true, spots: [[20, 30]] } };
const SLOT: SlotDraw = { line: [lineEdge(0, 10, 60, 10)], open: [true, false], holes: [null, null], wide: 10, size: 10, fit: null, skin: 0, flute: 25, head: null };
const slot = (s: Partial<SlotDraw> = {}, p: Partial<CraftPart> = {}): CraftPart => ({ ...BLANK, kind: 'slot', tool: mill('1', 10), floor: -8, slot: { ...SLOT, ...s }, ...p });
const clamp = (x0: number, y0: number, x1: number, y1: number, top: number | null): Clamp => ({ x0, y0, x1, y1, top });
const body = (call: string, flute: number | null, shank: number | null, out: number | null, holder: number | null): ToolBody => ({ call, flute, shank, out, holder });
const ask = (o: Partial<HoldAsk>): HoldAsk => ({ jaws: null, clamps: [], bodies: [], spare: null, ...o });
function built(job: CraftJob, dialect: CraftDialect = 'fanuc') {
  const got = run(makeCraft(job));
  if (!got.ok) throw new Error(JSON.stringify(got.whys));
  const head = { dialect, inch: false, wcs: 'G54', cool: false } as const;
  const made = writeCraft(job, got.cuts, head);
  const now = parseForView(dialect === 'heidenhain' ? 'a.h' : 'a.nc', new TextEncoder().encode(made.text), dialect === 'heidenhain' ? undefined : { dialect, lathe: false }).nc as unknown as CraftDoc;
  return { job, made, now, cuts: got.cuts };
}
const HOLE = built(jobOf(hole));
const see = (q: ReturnType<typeof built>, o: Partial<HoldAsk>, from: Float32Array | null = null) => run(seeFixtures(q.job, q.made, q.now, ask(o), from));
const hits = (q: ReturnType<typeof see>): unknown[] => q.hits.map((h) => [h.part, h.lump, h.item, r2(h.deep), h.rapid]);

describe('물린 것에 닿는가', () => {
  it('날은 비켜 가고 자루와 홀더만 닿는 것을 높이까지 가린다', () => {
    // 구멍의 왼쪽 벽은 X15: 클램프의 끝(X12)까지 3. 바닥에서 홀더의 아랫면은 −15 + 20 = 5, 클램프의 윗면은 8
    const near = clamp(0, 20, 12, 40, 8);
    const all = [
      see(HOLE, { clamps: [near] }),
      see(HOLE, { clamps: [near], bodies: [body('1', 10, 12, 24, 40)] }),
      see(HOLE, { clamps: [near], bodies: [body('1', 10, 12, 20, 40)] }),
      see(HOLE, { clamps: [clamp(0, 20, 14, 40, 8)], bodies: [body('1', 10, 14, 30, 40)] }),
      see(HOLE, { clamps: [clamp(0, 20, 16, 40, 8)] }),
    ];
    expect(all.map(hits)).toEqual([[], [], [[0, 2, 1, 3, false]], [[0, 1, 1, 13, false]], [[0, 0, 1, 23, false]]]);
    // 날까지는 옆으로 3. 끝에서 24 위의 홀더는 클램프의 위로 1
    expect(all.slice(0, 2).map((q) => [r2(q.near!.gap), q.near!.lump])).toEqual([[3, 0], [1, 2]]);
    expect([all[0]!.near!.x, all[0]!.near!.y].map(r2)).toEqual([12, 30]);
  });

  it('넣지 않은 것은 닿지 않는다고 하지 않고 무엇을 보지 않았는지 준다', () => {
    const q = see(HOLE, { clamps: [clamp(0, 20, 30, 40, null), { ...clamp(0, 0, 5, 5, 9), x1: null }], bodies: [body('1', 10, null, 20, 40)] });
    expect([q.hits, q.near, q.gaps]).toEqual([[], null, [{ what: 'top', clamp: 1 }, { what: 'place', clamp: 2 }, { what: 'shank', call: '1' }]]);
    expect(see(HOLE, {}).gaps.map((g) => g.what)).toEqual(['none', 'shank', 'holder']);
    const jaws: Jaws = { axis: 0, sides: [0, 100], top: -5, wide: null, mid: null, thick: null };
    expect(holdHead(HOLE.job, ask({ jaws, clamps: [clamp(30, 5, 10, -5, 12), clamp(0, 0, 1, 1, null)], bodies: [body('1', 10, 10, null, null)] }))).toEqual(['CHECKED - VISE JAWS ON X SIDES TOP Z-5', 'CHECKED - CLAMP 1 X10 Y-5 TO X30 Y5 TOP Z12', 'NOT CHECKED - CLAMP 2, HEIGHT NOT GIVEN', 'NOT CHECKED - HOLDER OF TOOL 1']);
    expect(holdHead(HOLE.job, ask({ jaws: { ...jaws, top: null } }))).toEqual(['NOT CHECKED - VISE, JAW HEIGHT NOT GIVEN', 'NOT CHECKED - SHANK OF TOOL 1', 'NOT CHECKED - HOLDER OF TOOL 1']);
  });

  it('안전 높이가 물린 것보다 높지 않으면 가장 높은 것을 말하고, 급속이 그 위를 지난다', () => {
    expect([30, 29.9].map((z) => see(HOLE, { clamps: [clamp(60, 0, 70, 10, 3), clamp(80, 40, 90, 50, z)] }).low)).toEqual([{ item: 2, top: 30 }, null]);
  });

  it('조의 크기를 넣지 않은 쪽은 끝없이 막힌 것으로 보고, 넣으면 그 크기로 본다', () => {
    // 왼쪽으로 트인 홈(Y10, 깊이 8)에서 공구가 소재 밖 X−5 너머까지 나간다. 조의 윗면은 −5
    const open = built(jobOf(slot()));
    const jaws = (o: Partial<Jaws>): Jaws => ({ axis: 0, sides: [0, 100], top: -5, wide: null, mid: null, thick: null, ...o });
    const all = [jaws({}), jaws({ wide: 20, mid: null }), jaws({ wide: 20, mid: 40 }), jaws({ top: -9 }), jaws({ axis: 1, sides: [0, 60] })].map((j) => see(open, { jaws: j }));
    expect(all.map(hits)).toEqual([[[0, 0, 0, 3, false]], [[0, 0, 0, 3, false]], [], [], []]);
    // 조의 폭과 가운데가 소재의 옆(Y0 ~ 60)을 비켜나면 물 수 없다
    expect([70, 69].map((mid) => see(open, { jaws: jaws({ wide: 20, mid }) }).loose)).toEqual([true, false]);
    // 조는 Y30부터, 공구의 옆은 Y15까지: 15. 아래로 1. 앞의 조(Y0)까지 5
    expect(all.slice(2).map((q) => r2(q.near!.gap))).toEqual([15, 1, 5]);
  });

  it('귀를 거꾸로 넣은 클램프와 다른 컨트롤러의 글도 같고, T홈 커터는 온 머리로 본다', () => {
    const hei = built(jobOf(hole), 'heidenhain');
    expect([see(HOLE, { clamps: [clamp(16, 40, 0, 20, 8)] }), see(hei, { clamps: [clamp(0, 20, 16, 40, 8)] })].map(hits)).toEqual([[[0, 0, 1, 23, false]], [[0, 0, 1, 23, false]]]);
    const neck = slot({ wide: 12, size: 12 }, { floor: -12 });
    const head: CraftPart = { ...slot({ wide: 20, size: 20, flute: 6, head: { neck: 12, high: 6, shank: 10, reach: 30 } }, { floor: -12 }), kind: 'tee', tool: mill('2', 20, { shank: 10 }) };
    const tee = built(jobOf(neck, head));
    // 홈의 밖에 선 낮은 블록(Y17 너머): 목을 깎는 엔드밀의 옆은 Y16까지, 머리의 옆은 Y20까지
    expect(hits(see(tee, { clamps: [clamp(-30, 17, -1, 30, -2)] }))).toEqual([[1, 0, 1, 10, expect.any(Boolean)]]);
  });

  it('자루와 홀더가 소재의 남은 벽에 닿는 것도 자리와 모자란 길이로 준다', () => {
    const pocket: CraftPart = { ...BLANK, kind: 'pocket', tool: mill('3', 10), x: 50, y: 30, w: 30, l: 24, r: 6, floor: -15, down: 5, side: 5 };
    const q = built(jobOf(pocket));
    const rubs = [body('3', 20, 10, 12, 40), body('3', 20, 10, 16, 40)].map((b) => see(q, { bodies: [b] }).rubs.map((r) => [r.lump, r.call, r2(r.deep)]));
    expect(rubs).toEqual([[[2, '3', 3]], []]);
  });
});

describe('첫 물림이 남긴 모양', () => {
  const none: Hold = { way: 'none', grip: 0, under: 99 };
  const first = (...parts: CraftPart[]): CraftJob => ({ ...jobOf(...parts), safe: 30 });
  const boss: CraftPart = { ...BLANK, kind: 'boss', tool: mill('1', 10), x: 50, y: 30, w: 80, l: 40, r: 0, floor: -20, down: 20, side: 9 };
  const plan = (one: CraftJob, hold: Hold) => {
    const a: FlipAsk = { first: one, axis: 'x', zero: [-1, -1], on: 'stock', level: 'rest', thick: 20, safe: 50, hold: { 1: none, 2: hold } };
    const g = planFlip(a);
    if (!g.ok) throw new Error(JSON.stringify(g.whys));
    return g.plan;
  };
  const grid = (q: ReturnType<typeof built>) => {
    const seen = run(checkCraft(q.job, q.cuts, q.made, { dialect: 'fanuc', inch: false, wcs: 'G54', cool: false }, q.now));
    if (!seen.ok) throw new Error(seen.fault);
    return seen.grid;
  };

  it('첫 물림에서 잘라 낸 부품의 옆으로 트이는 홈은 거기서 빠져나간다', () => {
    const one = built(first(boss));
    const p = plan(one.job, none);
    // 부품은 앞에서 본 X10 ~ 90 · Y10 ~ 50. 홈은 부품의 왼쪽 옆 X10에서 트인다
    const own = slot({ line: [lineEdge(10, 30, 50, 30)], open: [true, false] }, { floor: 12 });
    const two = turnJob(p, [own]);
    if (!two.ok) throw new Error('turn');
    const solid = run(makeCraft(two.job));
    expect(solid.ok ? '' : solid.whys[0]!.text).toBe('slot-inside');
    two.job.gone = goneOf(p, one);
    const q = built(two.job);
    // 공구의 반지름 5와 여유 2: 가운데는 부품의 옆에서 7 밖. 그물의 한 칸까지 더 나갈 수 있다
    const out = Math.min(...q.cuts[0]!.steps.map((s) => s.x));
    expect(out).toBeLessThanOrEqual(10 - 7);
    expect(out).toBeGreaterThan(10 - 7 - 1.4);
    const ends = run(seeFlip(p, { job: one.job, cuts: one.cuts, grid: grid(one) }, [own], { job: q.job, cuts: q.cuts, grid: grid(q) }));
    expect(ends.ok || ends.whys).toBe(true);
    // 다듬질할 살이 있으면 벽을 다듬으러 부품의 밖으로 급속으로 내려간다. 네모난 소재로만 보면 소재를 지난다고 막는다
    const fine = turnJob(p, [slot({ line: [lineEdge(10, 30, 50, 30)], open: [true, false], wide: 12, size: 12, skin: 0.2 }, { floor: 12 })]);
    if (!fine.ok) throw new Error('turn');
    fine.job.gone = goneOf(p, one);
    const skin = built(fine.job);
    const left = leftOver(p, grid(one), fine.job);
    expect([null, left].map((f) => ((r) => (r.ok ? 'ok' : r.fault))(run(checkCraft(skin.job, skin.cuts, skin.made, { dialect: 'fanuc', inch: false, wcs: 'G54', cool: false }, skin.now, f))))).toEqual(['rapid', 'ok']);
    // 바닥까지 잘라 낸 데는 비어 있다: 부품의 밖에서 홀더가 닿는다고 하지 않는다
    const from = leftOver(p, grid(one), q.job);
    const low: ToolBody[] = [body('1', 20, 10, 9, 14)];
    expect([null, from].map((f) => see(q, { bodies: low }, f).rubs.length)).toEqual([0, 0]);
    expect([...new Set(from)].sort((a, b) => a - b)).toEqual([0, 20]);
    const at = (x: number, y: number): number => from[Math.round((y / 60) * (grid(one).spec.ny - 1)) * grid(one).spec.nx + Math.round((x / 100) * (grid(one).spec.nx - 1))]!;
    expect([at(5, 30), at(15, 30), at(50, 55), at(50, 45)]).toEqual([0, 20, 0, 20]);
  });

  it('조가 첫 물림에서 깎아 낸 데만 물면 물 수 없다고 하고, 벽의 뒤가 비었으면 그 두께를 준다', () => {
    /** 첫 물림에서 앞쪽(Y0 ~ 10)으로 트인 포켓 X30 ~ 70과, 왼쪽 벽의 뒤 3 mm에 판 포켓 */
    const open: CraftPart = { ...BLANK, kind: 'slot', tool: mill('1', 10), floor: -15, slot: { ...SLOT, line: [lineEdge(50, 0, 50, 20)], open: [true, false], wide: 40, size: 40 } };
    const behind: CraftPart = { ...BLANK, kind: 'pocket', tool: mill('1', 10), x: 15, y: 45, w: 24, l: 20, r: 6, floor: -15, side: 5 };
    const one = built(first(open, behind));
    const p = (h: Hold) => plan(one.job, h);
    const at = grid(one);
    const look = (h: Hold) => run(seeHold(p(h), 2, { ...one.job, ...p(h).stock, parts: [] }, [], at));
    // 앞뒤로 물면 조의 폭 20이 홈의 안(X40 ~ 60)에 온다. 가운데를 X15로 옮기면 살을 문다
    const y = (mid: number | null, wide: number | null): Hold => ({ way: 'y', grip: 8, under: 0, wide, mid });
    const told = [y(50, 20), y(15, 20), y(null, 20), y(200, 20)].map(look).map((q) => (q.ok ? r2(q.facts.long) : q.whys.map((w) => w.text)));
    expect(told[0]).toEqual(['bare']);
    expect(told[3]).toEqual(['bare']);
    expect(Math.abs((told[1] as number) - 20)).toBeLessThan(0.6);
    expect(Math.abs((told[2] as number) - 60)).toBeLessThan(1.2);
    // 왼쪽과 오른쪽을 물면 포켓의 벽(X0 ~ 3)이 얇다. 마디로 재므로 칸 둘(0.4)까지 얇게 말한다
    const x = look({ way: 'x', grip: 8, under: 0 });
    if (!x.ok) throw new Error('x');
    expect(x.facts.weak!.t).toBeLessThanOrEqual(3);
    expect(x.facts.weak!.t).toBeGreaterThan(2.5);
    expect([x.facts.weak!.x, x.facts.weak!.y > 35 && x.facts.weak!.y < 55]).toEqual([0, true]);
  });
});

describe('홈', () => {
  it('트인 끝에서 공구의 둘레와 남은 살 사이는 넣은 여유보다 작지 않다', () => {
    // 목 14의 홈을 낸 소재의 귀(X0 Y23 · Y37)에서, 지름 20의 머리가 선 자리까지: 12보다 멀어야 한다(앞 판은 11.67)
    const line = [lineEdge(0, 30, 100, 30)];
    const open = [true, true] as const;
    const neck = slot({ line, open, wide: 14, size: 14 }, { floor: -14, tool: mill('1', 12) });
    const head: CraftPart = { ...slot({ line, open, wide: 20, size: 20, flute: 7, head: { neck: 14, high: 7, shank: 12, reach: 30 } }, { floor: -14 }), kind: 'tee', tool: mill('2', 20, { shank: 12 }) };
    const tee = built(jobOf(neck, head)).cuts[1]!;
    const far = [tee.x, Math.max(...tee.steps.map((s) => s.x)) - 100].map((v) => Math.hypot(Math.abs(v), 7) - 10);
    expect(far.every((v) => v >= 2 - 1e-9 && v < 3.3)).toBe(true);
  });

  it('고리 모양의 홈은 줄을 돌며 내려가고, 두 벽을 저마다 하향으로 다듬는다', () => {
    const circle = (r: number): Edge[] => [0, 1, 2, 3].map((k) => arcEdge(50, 30, r, (k * Math.PI) / 2, Math.PI / 2));
    const ring = (line: Edge[], s: Partial<SlotDraw> = {}, p: Partial<CraftPart> = {}): CraftPart => slot({ line, ring: true, open: [false, false], wide: 4, size: 4, skin: 0.1, ...s }, { tool: mill('1', 3), floor: -2, down: 1, side: 1, enter: 'ramp', angle: 3, ...p });
    // 안지름 32의 안쪽 벽, 폭 4: 가운데 줄은 반지름 18
    const line = ringLine(circle(16), 2);
    expect(line.map((e) => r2(e.r))).toEqual([18, 18, 18, 18]);
    const q = built(jobOf(ring(line)));
    const seen = run(checkCraft(q.job, q.cuts, q.made, { dialect: 'fanuc', inch: false, wcs: 'G54', cool: false }, q.now));
    if (!seen.ok) throw new Error(seen.fault);
    expect([...seen.facts[0]!.slot!.wide, seen.facts[0]!.floor].map(r2)).toEqual([4, 4, -2]);
    // 마지막 두 바퀴: 바깥벽(반지름 18.5)은 반시계, 안벽(17.5)은 시계
    const last = q.cuts[0]!.steps.filter((s) => s.how === 2 && s.arc && Math.hypot(s.arc.cx - 50, s.arc.cy - 30) < 1e-6).map((s) => [r2(Math.hypot(s.x - 50, s.y - 30)), Math.sign(s.arc!.sweep)]);
    expect([last.find((v) => v[0] === 18.5), last.at(-1)]).toEqual([[18.5, 1], [17.5, -1]]);
    const why = (...l: CraftPart[]): string[] => ((r) => (r.ok ? [] : r.whys.map((w) => w.text)))(run(makeCraft(jobOf(...l))));
    expect([why(ring(line, {}, { floor: -20 })), why(ring(ringLine(circle(1.5), -2))), why(ring(line, {}, { tool: mill('1', 3.9) })), why(ring(circle(29.5)))]).toEqual([['ring-through'], ['ring-small'], ['slot-tight'], ['slot-side']]);
  });

  it('반지름 2 ~ 3 mm의 작은 고리도 적은 글 그대로 다시 읽힌다', () => {
    const H = (dialect: CraftDialect, inch: boolean) => ({ dialect, inch, wcs: 'G54', cool: false }) as const;
    /** [컨트롤러, 가운데, 반지름, 첫 각, 폭, 지름, 바닥, 한 층, 각, 상향] 견주다 앱의 확인이 막던 꼴 셋: 몇 µm짜리 토막, 90도가 아닌 나선 뒤의 4분의 1바퀴(CP), 어느 중심으로도 두 반지름이 맞지 않던 짧은 나선 */
    const cases: readonly (readonly [CraftDialect, boolean, number, number, number, number, number, number, number, number, number, CraftPart['way']])[] = [
      ['fanuc', true, 2.537166447595026, 1.5412872217184916, 0.11811023622047245, 7.694531860245165, 0.189, 0.1504, -0.0827, 0.0394, 2, 'climb'],
      ['heidenhain', false, 35.141094, 35.062783, 3, 4.71238898038469, 4.85, 2.86, -3.3, 4, 2, 'climb'],
      ['fanuc', true, 2.198054, 1.545869, 0.09448818897637795, 5.368374867314246, 0.1417, 0.1339, -0.0827, 0.0394, 5, 'up'],
    ];
    const told = cases.map(([dialect, inch, cx, cy, r, a0, wide, dia, floor, down, angle, way]) => {
      const line = [0, 1, 2, 3].map((k) => arcEdge(cx, cy, r, a0 - (k * Math.PI) / 2, -Math.PI / 2));
      const job: CraftJob = { ...jobOf(slot({ line, ring: true, open: [false, false], wide, size: wide }, { tool: mill('3', dia), floor, down, side: dia * 0.3, enter: 'ramp', angle, way })), ...(inch ? { stock: { x: 3.937, y: 3.1496, top: 0, bottom: -0.4724 }, safe: 0.7874, gap: 0.0394, clear: 0.0787, mm: 25.4 } : {}) };
      const got = run(makeCraft(job));
      if (!got.ok) return got.whys[0]!.text;
      const made = writeCraft(job, got.cuts, H(dialect, inch));
      const now = parseForView(dialect === 'heidenhain' ? 'a.h' : 'a.nc', new TextEncoder().encode(made.text), dialect === 'heidenhain' ? undefined : { dialect, lathe: false }).nc as unknown as CraftDoc;
      const seen = run(checkCraft(job, got.cuts, made, H(dialect, inch), now));
      return seen.ok ? 'ok' : `${seen.fault} ${seen.text ?? ''}`;
    });
    expect(told).toEqual(['ok', 'ok', 'ok']);
  });
});
