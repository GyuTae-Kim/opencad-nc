/**
 * 658차: 홈 깎기(src/craft-slot.ts · craft-slot-check.ts) — 키 홈 · 긴 구멍 · T홈의 길, 공차의 가운데, 트인 끝과 넓은 구멍, 짓지 않는 까닭, 망가진 글을 내지 않는 것. 답은 손셈이다.
 * 무작위 홈을 앱 밖의 작은 기계로 쓸어 점마다 견준 것은 README 658차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { makeCraft, type CraftCut, type CraftJob, type CraftPart, type CraftTool } from '../src/craft';
import { checkCraft, type CraftDoc } from '../src/craft-check';
import { planFlip, seeFlip, turnJob, type FlipAsk } from '../src/craft-flip';
import { partedBy } from '../src/craft-loose';
import type { SlotDraw, SlotHead } from '../src/craft-slot';
import { writeCraft, type CraftDialect } from '../src/craft-write';
import { arcEdge, lineEdge, type Edge } from '../src/rest-curve';
import { fileTool } from '../src/sim/tool';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const r3 = (v: number): number => Number(v.toFixed(3)) + 0;
const BLANK = { down: 2, side: 3, leave: 0, under: 0, way: 'climb', enter: 'ramp', angle: 3, x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, q: 0, cycle: 'drill', top: null } as const;
const mill = (call: string, dia: number, more: Partial<CraftTool> = {}): CraftTool => ({ call, h: null, dia, spin: 3000, feed: 300, plunge: 100, ...more });
/** 8 P9(−0.015 / −0.051): 가운데는 7.967. 지름 7.5로 벽마다 0.1을 남긴다 */
const KEY: SlotDraw = { line: [lineEdge(20, 30, 42, 30)], open: [false, false], holes: [null, null], wide: 7.967, size: 8, fit: [-0.015, -0.051], skin: 0.1, flute: 20, head: null };
const key = (s: Partial<SlotDraw> = {}, p: Partial<CraftPart> = {}): CraftPart => ({ ...BLANK, kind: 'slot', tool: mill('1', 7.5), floor: -4, slot: { ...KEY, ...s }, ...p });
/** 목 12 · 머리 21 × 9 · 깊이 20의 T홈. 커터는 머리 21 × 9, 목 10.5 */
const HEAD: SlotHead = { neck: 12, high: 9, shank: 10.5, reach: 25 };
const neck = (s: Partial<SlotDraw> = {}, p: Partial<CraftPart> = {}): CraftPart => key({ line: [lineEdge(0, 30, 60, 30)], open: [true, false], wide: 12, size: 12, fit: null, skin: 0, flute: 25, ...s }, { tool: mill('1', 10), floor: -20, down: 5, ...p });
const tee = (s: Partial<SlotDraw> = {}, p: Partial<CraftPart> = {}, h: Partial<SlotHead> = {}): CraftPart => ({ ...neck({ wide: 21, size: 21, flute: 9, head: { ...HEAD, ...h }, ...s }), kind: 'tee', tool: mill('2', 21, { shank: h.shank ?? HEAD.shank }), ...p });
const jobOf = (...parts: CraftPart[]): CraftJob => ({ stock: { x: 100, y: 60, top: 0, bottom: -30 }, origin: 'corner', safe: 30, gap: 1, clear: 2, mm: 1, parts });
function built(job: CraftJob, dialect: CraftDialect = 'fanuc', bend?: (c: CraftCut) => void) {
  const got = run(makeCraft(job));
  if (!got.ok) throw new Error(JSON.stringify(got.whys));
  const cut = got.cuts[got.cuts.length - 1]!;
  bend?.(cut);
  const head = { dialect, inch: false, wcs: 'G54', cool: false } as const;
  const made = writeCraft(job, got.cuts, head);
  const hei = dialect === 'heidenhain';
  const now = parseForView(hei ? 'a.h' : dialect === 'siemens' ? 'a.mpf' : 'a.nc', new TextEncoder().encode(made.text), hei ? undefined : { dialect, lathe: false }).nc as unknown as CraftDoc;
  const seen = run(checkCraft(job, got.cuts, made, head, now));
  return { text: made.text, cut, cuts: got.cuts, seen, fault: seen.ok ? '' : seen.fault, fact: seen.ok ? seen.facts[seen.facts.length - 1]! : null };
}
const whys = (...parts: CraftPart[]): string[] => ((r) => (r.ok ? [] : r.whys.map((w) => [w.text, ...w.at.map(r3)].join(' '))))(run(makeCraft(jobOf(...parts))));
const inch = (v: number): number => v / 25.4;

describe('키 홈과 긴 구멍', () => {
  it('공차의 가운데로 깎고, 다듬질은 온 깊이에서 한 바퀴로 두 벽을 모두 하향으로 지난다', () => {
    const { text, cut, fact, fault } = built(jobOf(key()));
    expect(fault).toBe('');
    // (7.967 − 7.5) ÷ 2 = 0.2335. 층 둘(−2, −4)에서는 0.1335까지, 마지막에 벽으로
    const at = cut.steps.filter((s) => s.how === 2).map((s) => [r3(s.y - 30), s.z] as const);
    expect([...new Set(at.filter(([, z]) => z === -2).map(([y]) => y))].sort((a, b) => a - b)).toEqual([-0.134, 0, 0.134]);
    // 아래쪽 벽(Y−)은 X+로, 위쪽 벽은 X−로: 벽이 가는 쪽의 오른쪽이다
    const walls = cut.steps.flatMap((s, k, l) => (k && !s.arc && Math.abs(Math.abs(s.y - 30) - 0.2335) < 1e-9 && s.y === l[k - 1]!.y ? [[Math.sign(s.y - 30), Math.sign(s.x - l[k - 1]!.x), s.z]] : []));
    expect(walls.length).toBeGreaterThan(1);
    expect(walls.every(([side, way, z]) => way === -side! && z === -4)).toBe(true);
    // 적는 자리가 0.001이라 벽마다 그 반까지 어긋날 수 있다
    expect(fact!.slot!.wide.map((w) => Math.abs(w - 7.967) < 0.00101)).toEqual([true, true]);
    expect([fact!.floor, r3(fact!.step)]).toEqual([-4, 2]);
    expect(text).toContain('(WIDTH 7.967 LIMITS 7.949 TO 7.985 - TOOL CENTER PATH, NO G41 G42)');
    // 상향이면 거꾸로
    const up = built(jobOf(key({}, { way: 'up' }))).cut.steps;
    expect(up.some((s, k, l) => k && !s.arc && Math.abs(s.y - 29.7665) < 1e-9 && s.y === l[k - 1]!.y && s.x < l[k - 1]!.x)).toBe(true);
  });
  it('어느 컨트롤러의 글도 다시 읽으면 같은 홈이고, 굽은 줄과 인치와 공구의 폭 그대로도 된다', () => {
    for (const d of ['haas', 'siemens', 'heidenhain', 'linuxcnc', 'grbl'] as const) expect([d, built(jobOf(key()), d).fault]).toEqual([d, '']);
    // 20 → 32의 곧은 데, 반지름 12로 90도, 다시 10
    const bow: Edge[] = [lineEdge(20, 20, 32, 20), arcEdge(32, 32, 12, -Math.PI / 2, Math.PI / 2), lineEdge(44, 32, 44, 42)];
    const bowed = built(jobOf(key({ line: bow })));
    expect([bowed.fault, r3(bowed.fact!.size[0])]).toEqual(['', r3(22 + 6 * Math.PI)]);
    // 공차 안의 폭인 공구로 다듬지 않고: 가운데만 지나고 폭은 공구의 것
    const plain = built(jobOf(key({ wide: 8.009, fit: [0.018, 0], skin: 0 }, { tool: mill('1', 8.01) })));
    expect([plain.fault, plain.cut.rings, r3(plain.fact!.slot!.wide[1])]).toEqual(['', 1, 8.01]);
  });
  it('트인 끝은 소재 밖까지 나가고, 비스듬히 트이면 늦게 끝나는 벽까지 다 깎는다', () => {
    const s = built(jobOf(key({ line: [lineEdge(0, 30, 30, 30)], open: [true, false] })));
    // 공구의 반지름 3.75 + 옆에서 뗄 거리 2
    const out = Math.min(...s.cut.steps.map((q) => q.x));
    expect([s.fault, out <= -5.75, out > -6.5]).toEqual(['', true, true]);
    // 소재의 옆까지 남는 살은 벽에 곧게 잰다(30 − 7.967 ÷ 2). 트인 끝의 곁을 소재의 끝까지로 재어 얇다고 말하지 않는다
    expect(s.cut.slot!.side!.t).toBeCloseTo(26.0165, 3);
    // 45도로 나가는 홈: 공구가 소재의 옆에서 2만큼 떨어질 때까지(줄을 따라 8.13) 곧게 더 나간다
    const lean = built(jobOf(key({ line: [lineEdge(0, 30, 20, 50)], open: [true, false] })));
    const end = lean.cut.steps.reduce((q, s) => (s.x < q.x ? s : q));
    expect([lean.fault, end.x < -5.7, Math.abs(end.y - 30 - end.x) < 0.5]).toEqual(['', true, true]);
    // 소재의 끝까지 가지 않고 그치면 늦게 끝나는 벽에 살이 남는다
    const shy = (c: CraftCut): void => {
      for (const s of [c, ...c.steps]) if (s.x < -1) [s.x, s.y] = [-1, s.y - s.x - 1];
    };
    expect(built(jobOf(key({ line: [lineEdge(0, 30, 20, 50)], open: [true, false] })), 'fanuc', shy).fault).toBe('left');
  });
  it('지을 수 없으면 까닭과 수', () => {
    expect([
      whys(key({}, { tool: mill('1', 7.8) })),
      whys(key({ flute: 3 })),
      whys(key({ line: [lineEdge(20, 30, 30, 30), lineEdge(30, 30, 40, 35)] })),
      whys(key({ line: [lineEdge(20, 20, 30, 20), arcEdge(30, 23, 3, -Math.PI / 2, Math.PI / 2)] })),
      whys(key({ open: [true, false] })),
      whys(key({ line: [lineEdge(3, 30, 30, 30)] })),
      whys(key({ line: [lineEdge(20, 30, 22, 30)] })),
      whys(key({ line: [] })),
      whys(key({ line: [lineEdge(20, 30, 40, 30), arcEdge(40, 34.2, 4.2, -Math.PI / 2, 1.25 * Math.PI), lineEdge(40 - 4.2 * Math.SQRT1_2, 34.2 + 4.2 * Math.SQRT1_2, 30, 30.0)] })),
      whys(key({ skin: 0 }, { tool: mill('1', 8) })),
    ].map((l) => l[0])).toEqual(['slot-tight 7.8 7.767 0.1', 'slot-long 4 3', 'slot-bend 30 30 26.565', 'slot-curve 32.121 20.879 3 3.983', 'slot-inside 20 30', 'slot-side 3 30', 'deep-ramp 20 30 2 3.75', 'slot-short 0 0', expect.stringMatching(/^slot-(self|bend)/), 'slot-thin 8 7.967']);
  });
  it('포켓으로 트인 끝은 포켓 안에서 빠져나가고, 맞은편 벽에 닿을 만큼 좁으면 짓지 않는다', () => {
    const pocket = (w: number): CraftPart => ({ ...BLANK, kind: 'pocket', tool: mill('3', 6), floor: -4, x: 50 - w / 2, y: 30, w, l: 40, r: 3 });
    const s = key({ line: [lineEdge(50, 30, 80, 30)], open: [true, false] });
    expect(built(jobOf(pocket(20), s)).fault).toBe('');
    expect(whys(pocket(11), s)[0]).toBe('slot-mouth 50 30 11.5');
  });
  it('끝에서 끝까지 바닥을 뚫으면 소재가 갈린다고 안다', () => {
    const job = jobOf(key({ line: [lineEdge(0, 30, 100, 30)], open: [true, true], flute: 40 }, { floor: -30, down: 15 }));
    const got = run(makeCraft(job));
    expect(got.ok && run(partedBy(job, got.cuts)).map((q) => q.what)).toEqual(['piece']);
  });
});

describe('T홈', () => {
  it('트인 끝의 밖에서만 오르내리고, 살 속에서는 모두 이송이다', () => {
    const { text, cut, fact, fault } = built(jobOf(neck(), tee()));
    expect(fault).toBe('');
    const ups = cut.steps.filter((s, k, l) => k && s.z !== l[k - 1]!.z);
    // 커터의 반지름 10.5 + 뗄 거리 2. 먼저 깎은 목의 홈이 입구를 넓혀 두었으므로 가장 가까운 살은 목의 귀(0, 24)다
    expect([cut.steps.every((s) => s.how > 0), ups.length, Math.hypot(cut.x, 6) > 12.45, r3(cut.steps[cut.steps.length - 1]!.x - cut.x)]).toEqual([true, 0, true, 0]);
    expect([fact!.slot!.high, fact!.slot!.wide.map(r3), fact!.floor]).toEqual([9, [21, 21], -20]);
    expect(text).toContain('T SLOT CUTTER');
    expect(text).toContain('CUTTER GOES DOWN AND UP ONLY OUTSIDE OR IN THE WIDE HOLE');
  });
  it('커터가 머리보다 가늘고 낮으면 옆으로 넓히고 아래부터 높이를 나눈다', () => {
    const { cut, fault, fact } = built(jobOf(neck(), tee({ flute: 5 }, { tool: mill('2', 20, { shank: 10 }), side: 0.3 }, { shank: 10 })));
    // (21 − 20) ÷ 2 = 0.5를 0.3씩 두 겹, 높이 9를 5로 두 번(−20, −16)
    expect([fault, cut.rings, cut.slot!.levels, r3(cut.slot!.half), fact!.slot!.high]).toEqual(['', 3, [-20, -16], 0.5, 9]);
  });
  it('막힌 홈이면 넣을 구멍이 있어야 한다: 앞의 가공이 판 것, 이미 뚫린 것, 좁거나 얕은 것', () => {
    const line = [lineEdge(30, 30, 70, 30)];
    const shut = { line, open: [false, false] as const };
    const hole = (w: number, floor: number): CraftPart => ({ ...BLANK, kind: 'round', tool: mill('3', 8), floor, down: 5, x: 30, y: 30, w });
    expect(whys(neck(shut), tee(shut))[0]).toBe('tee-shut 21.2');
    expect(whys(hole(22, -19), neck(shut), tee(shut))[0]).toBe('tee-shut 21.2');
    expect(built(jobOf(hole(22, -20), neck(shut), tee(shut))).fault).toBe('');
    expect(built(jobOf(neck(shut), tee({ ...shut, holes: [22, null] }))).fault).toBe('');
    expect(whys(neck(shut), tee({ ...shut, holes: [21, null] }))[0]).toBe('tee-hole 21 21.2');
  });
  it('커터가 살이나 벽에 닿을 것이면 까닭과 수', () => {
    const t = (s: Partial<SlotDraw>, p: Partial<CraftPart> = {}, h: Partial<SlotHead> = {}): string => whys(neck(), tee(s, p, h))[0]!;
    expect([
      t({}, { tool: mill('2', 20, { shank: 11 }) }, { shank: 11 }),
      t({}, {}, { reach: 19 }),
      t({ flute: 9.5 }),
      t({ wide: 20 }),
      t({}, { floor: -30 }, { reach: 40 }),
      t({ flute: 21 }, {}, { high: 21 }),
      whys(tee())[0],
      whys(neck({}, { floor: -10 }), tee())[0],
    ]).toEqual(['tee-neck 12 12', 'tee-reach 20 19', 'tee-tall 9.5 9', 'tee-wide 21 20', 'tee-through -30 -30', 'tee-flange 1 0', 'tee-shallow 0 30 -11', 'tee-shallow 0 30 -11'].map((q) => (q.startsWith('tee-shallow') ? expect.stringMatching(/^tee-shallow [-\d.]+ 30 -11$/) : q)));
  });
  it('인치에서도 틈은 0.1 mm로 본다', () => {
    const small = (shank: number): string[] => {
      const k = (e: Edge): Edge => lineEdge(inch(e.ax), inch(e.ay), inch(e.bx), inch(e.by));
      const [a, b] = [neck(), tee({}, {}, { shank })].map((p): CraftPart => ({ ...p, floor: inch(p.floor), down: inch(p.down), side: inch(p.side), tool: { ...p.tool, dia: inch(p.tool.dia), ...(p.tool.shank ? { shank: inch(p.tool.shank) } : {}) }, slot: { ...p.slot!, line: p.slot!.line.map(k), wide: inch(p.slot!.wide), size: inch(p.slot!.size), flute: inch(p.slot!.flute), head: p.slot!.head && { neck: inch(12), high: inch(9), shank: inch(shank), reach: inch(25) } } }));
      const r = run(makeCraft({ stock: { x: inch(100), y: inch(60), top: 0, bottom: inch(-30) }, origin: 'corner', safe: 1, gap: 0.04, clear: 0.08, mm: 25.4, parts: [a!, b!] }));
      return r.ok ? [] : r.whys.map((w) => w.text);
    };
    expect([small(11.7), small(11.9)]).toEqual([[], ['tee-neck']]);
  });
});

describe('다시 읽어 잰 뒤에만', () => {
  it('길이 조금만 어긋나도 내지 않는다', () => {
    const last = (c: CraftCut): CraftCut['steps'][number] => [...c.steps].reverse().find((s) => s.how === 2 && !s.arc)!;
    const spoil: [string, (c: CraftCut) => void][] = [
      ['커터를 살 속에서 들어 올림', (c) => void c.steps.splice(1)],
      ['살 속에서 급속', (c) => void (last(c).how = 0)],
      ['옆으로 0.03 벗어남', (c) => void (last(c).y += 0.03)],
      ['바닥이 0.05 기욺', (c) => void (last(c).z += 0.05)],
      ['바닥까지 내려가기만 함', (c) => void (c.steps = c.steps.flatMap((s, _, l) => (s.z > Math.min(...l.map((q) => q.z)) || s.how < 2 ? [s] : [])))],
    ];
    expect(spoil.map(([n, f]) => [n, built(jobOf(neck(), tee()), 'fanuc', f).fault !== '', built(jobOf(key()), 'fanuc', f).fault !== ''])).toEqual(spoil.map(([n]) => [n, true, true]));
    // 벽을 거꾸로 돈 다듬질
    expect(built({ ...jobOf(key()) }, 'fanuc', (c) => {
      const up = run(makeCraft(jobOf(key({}, { way: 'up' }))));
      c.steps = (up as Extract<typeof up, { ok: true }>).cuts[0]!.steps;
    }).fault).toBe('hand');
  });
  it('뒤집어 물린 뒷면의 T홈도 앞뒤를 이어 본 모양과 같고, 가장 얇은 살을 말한다', () => {
    const first: CraftJob = { ...jobOf({ ...BLANK, kind: 'pocket', tool: mill('3', 6), floor: -6, x: 40, y: 30, w: 30, l: 20, r: 3 }), stock: { x: 100, y: 60, top: 0, bottom: -31 } };
    const ask = { first, axis: 'x', on: 'stock', zero: [-1, -1], level: 'rest', thick: 30, safe: 61, hold: { 1: { way: 'none', grip: 0, under: 20 }, 2: { way: 'none', grip: 0, under: 20 } } } as const satisfies FlipAsk;
    const p = planFlip(ask);
    if (!p.ok) throw new Error(JSON.stringify(p.whys));
    const asked: CraftPart[] = [{ ...BLANK, kind: 'face', tool: mill('4', 50), floor: 30, side: 40 }, neck({}, { floor: 10 }), tee({}, { floor: 10 })];
    const two = turnJob(p.plan, asked);
    if (!two.ok) throw new Error(JSON.stringify(two.whys));
    const [a, b] = [built(first), built(two.job)];
    if (!a.seen.ok || !b.seen.ok) throw new Error(`${a.fault} ${b.fault}`);
    const seen = run(seeFlip(p.plan, { job: first, cuts: a.cuts, grid: a.seen.grid }, asked, { job: two.job, cuts: b.cuts, grid: b.seen.grid }));
    // 두께 30에서 앞의 포켓 6과 뒤의 홈 20을 뺀 4
    expect(seen.ok && [seen.facts.thin.map((t) => [r3(t.t), t.wall]), seen.facts.pieces]).toEqual([[[4, false]], 1]);
  });
  it('깎기 탭은 T홈 커터의 이름을 알아본다', () => {
    expect(['T SLOT CUTTER D21', 'T-SLOT 25X11', 'T-Nutenfräser 25', 'T홈 커터', 'T溝フライス', 'D10 END MILL', 'T2 SLOT MILL', 'SLOT DRILL'].map((name) => !!fileTool({ name }).tee)).toEqual([true, true, true, true, true, false, false, false]);
  });
});
