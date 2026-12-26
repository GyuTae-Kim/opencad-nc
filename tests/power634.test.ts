/**
 * 634차: 깎는 힘과 동력(src/power.ts)과 거기에 드는 무는 양(sim/bite.ts · sim/turn.ts), 동력의 한도를 건 이송(src/feeds.ts), 선반의 척 · 심압대(sim/turn-hold.ts). 답은 모두 손셈이다.
 * 표에서 지은 무작위 프로그램을 표의 값에서 바로 셈한 것과 견준 것은 README 634차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { makeFeeds, planFeeds, type FeedAsk } from '../src/feeds';
import { feedFor, limitAt, loadOf, millCuts, powerOf, turnCuts, type PowerCuts, type PowerTool, type Stuff } from '../src/power';
import { measureBites, type Bites } from '../src/sim/bite';
import { gridFor } from '../src/sim/grid';
import { cutSpeeds } from '../src/sim/load';
import { TurnEngine, type TurnInput } from '../src/sim/turn';
import { turnFeeds, turnJobs, turnPoints, turnSpins, turnToolRows, type TurnToolTable } from '../src/sim/turn-setup';
import type { TurnHold } from '../src/sim/turn-hold';
import { sourceLine } from '../src/text';

const enc = new TextEncoder();
const run = <T>(g: Generator<unknown, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const read = (t: string, o: object) => parseForView('a.nc', enc.encode(t), { dialect: 'fanuc', steps: true, ...o } as never).nc!;
type Nc = ReturnType<typeof read>;
const STEEL: Stuff = { kc: 2000, mc: 0.25 };
const most = (c: PowerCuts, s: Stuff): { kw: number; nm: number; newton: number } =>
  c.cuts.reduce((a, x) => {
    const p = powerOf(x, s);
    return { kw: Math.max(a.kw, p.kw), nm: Math.max(a.nm, p.nm), newton: Math.max(a.newton, p.newton) };
  }, { kw: 0, nm: 0, newton: 0 });
const near = (got: Record<string, number>, want: Record<string, number>, part: number): string[] => Object.keys(want).filter((k) => !(Math.abs(got[k]! / want[k]! - 1) <= part)).map((k) => `${k} ${got[k]} ≠ ${want[k]}`);

// ── 밀링 ──
const mill = (body: string, tool: { kind: string; diameter: number; corner?: number; angle?: number }, teeth: number, inch = false): { nc: Nc; b: Bites; c: PowerCuts } => {
  const nc = read(`%\nO1\n${inch ? 'G20' : 'G21'} G90 G17 G94\nT1 M6\n${body}G0 Z50.\nM30\n%\n`, { lathe: false });
  const u = inch ? 1 / 25.4 : 1;
  const t = { corner: 0, angle: 118, ...tool } as never;
  const b = run(measureBites({ moves: { ...nc.moves, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep } as never, grid: gridFor({ min: [0, 0, -20 * u], max: [60 * u, 40 * u, 0] } as never, 240), tools: [{ number: 1, tool: t }], defaultTool: t }));
  const of = (): PowerTool => ({ teeth, drill: tool.kind === 'drill' ? (tool.angle ?? 118) / 2 : 0, kappa: 90, force: null, dia: tool.diameter, wide: () => tool.diameter });
  return { nc, b, c: millCuts(b, nc.moves, cutSpeeds(nc.moves, nc.arcs, nc.timeline, nc.pace?.extra), inch ? 25.4 : 1, of, { taps: nc.taps ?? [], skip: () => null, thin: true }) };
};

describe('밀링의 동력과 토크', () => {
  it('옆으로 깎기: 지름 10 · 날 4 · 폭 5 · 깊이 4 · F800 · S2000이면 Q 16 000, 칩은 0.1의 2/π', () => {
    // hm = 360 · 0.1 · 5 ÷ (π · 10 · 90) = 0.063 662, kc = 2000 · hm^−0.25 = 3981.6
    const kc = 2000 * 0.0636620 ** -0.25;
    const kw = (16000 * kc) / 6e7;
    const want = { kw, nm: (9549.2966 * kw) / 2000, newton: (9549.2966 * kw) / 2000 / 0.005 };
    const { c } = mill('S2000 M3\nG0 X-10. Y0. Z5.\nZ-4.\nG1 X70. F800.\n', { kind: 'flat', diameter: 10 }, 4);
    expect(near(most(c, STEEL), want, 0.06)).toEqual([]);
    expect([Math.round(kc), want.kw.toFixed(3), want.nm.toFixed(2)]).toEqual([3982, '1.062', '5.07']);
    // 같은 것을 인치로 적어도 같은 kW다
    const inch = mill('S2000 M3\nG0 X-.3937 Y0. Z.2\nZ-.15748\nG1 X2.756 F31.496\n', { kind: 'flat', diameter: 10 / 25.4 }, 4, true);
    expect(near(most(inch.c, STEEL), want, 0.06)).toEqual([]);
  });

  it('635차: 불 노즈로 온 폭 깎기 — 단면과 닿은 겉을 높이마다 더한 것과 같다', () => {
    // 지름 16 · 모서리 3 · 깊이 2 · 날 3 · F600 · S2000. 높이 h에서 반지름은 5 + √(9 − (3 − h)²)
    let [area, skin] = [0, 0];
    const r = (h: number): number => 5 + Math.sqrt(9 - (3 - h) ** 2);
    for (let k = 0; k < 2000; k++) {
      const [a, b] = [r(k / 1000), r((k + 1) / 1000)];
      area += (a + b) / 1000;
      skin += ((Math.PI * (a + b)) / 2) * Math.hypot(0.001, b - a);
    }
    const kw = (area * 600 * 2000 * ((0.1 * area) / skin) ** -0.25) / 6e7;
    const { c } = mill('S2000 M3\nG0 X-12. Y20. Z5.\nZ-2.\nG1 X70. F600.\n', { kind: 'bull', diameter: 16, corner: 3 }, 3);
    expect(near(most(c, STEEL), { kw, nm: (9549.2966 * kw) / 2000 }, 0.04)).toEqual([]);
  });

  it('드릴: Pc = fn · vc · D · kc ÷ 240 000, 미는 힘 = 0.5 · kc · D/2 · fn · sin 59°. 날 수를 모르면 2로 본다', () => {
    // 지름 10 · S1000 · F200: fn 0.2, vc 31.416, 칩 0.1 · sin 59° = 0.085 717
    const kc = 2000 * (0.1 * Math.sin((59 * Math.PI) / 180)) ** -0.25;
    const { c } = mill('S1000 M3\nG0 X30. Y20. Z5.\nG1 Z-15. F200.\n', { kind: 'drill', diameter: 10 }, 0);
    expect(near(most(c, STEEL), { kw: (0.2 * 31.41593 * 10 * kc) / 240000, newton: 0.5 * kc * 5 * 0.2 * Math.sin((59 * Math.PI) / 180) }, 0.01)).toEqual([]);
  });

  it('볼은 칩이 공의 겉에 퍼진다. 셈할 수 없는 것은 까닭을 센다(탭 · 회전수 · 날 수)', () => {
    // 지름 10인 볼로 깊이 5를 온 폭으로: 단면 π · 25 ÷ 2, 겉은 공의 앞쪽 4분의 1(π · 25) → 칩은 날 이송의 반
    const { c, b } = mill('S2000 M3\nG0 X-10. Y20. Z5.\nZ-5.\nG1 X70. F400.\n', { kind: 'ball', diameter: 10, corner: 5 }, 2);
    const mid = c.cuts[c.of[Array.from(b.from).findIndex((f, p) => f > 0.5 && b.state[p] === 2)]!]!;
    expect(Math.abs(mid.thick / 0.05 - 1)).toBeLessThan(0.05);
    expect([...mill('G0 X-10. Y0. Z5.\nZ-4.\nG1 X70. F800.\n', { kind: 'flat', diameter: 10 }, 4).c.lack.keys()]).toEqual(['spin']);
    expect([...mill('S900 M3\nG0 X-10. Y0. Z5.\nZ-4.\nG1 X70. F800.\n', { kind: 'flat', diameter: 10 }, 0).c.lack.keys()]).toEqual(['teeth']);
    // 탭은 이송으로 들어가고 나온다: 둘 다 세지 않는다
    const tap = mill('S500 M3\nG0 X30. Y20. Z5.\nG84 Z-10. R2. F500.\nG80\n', { kind: 'drill', diameter: 10 }, 0).c;
    expect([tap.cuts.length, [...tap.lack.keys()]]).toEqual([0, ['tap']]);
  });
});

describe('기계의 한도', () => {
  it('동력 7.5 kW · 효율 80% · 토크 60 N·m: 955 rpm까지는 토크, 그 위는 동력이 한도다', () => {
    const m = { kw: 7.5, eff: 80, nm: 60, table: [] };
    const say = (n: number): string[] => [limitAt(m, n).kw, limitAt(m, n).nm].map((v) => v.toFixed(2));
    expect([say(500), say(3000)]).toEqual([['3.14', '60.00'], ['6.00', '19.10']]);
    expect(limitAt({ kw: null, eff: null, nm: null, table: [] }, 900)).toEqual({ kw: Infinity, nm: Infinity, fast: false });
  });

  it('회전수마다의 토크: 사이는 동력을 곧게 잇는다. 표보다 느리면 첫 토크, 빠르면 마지막 동력', () => {
    // 1000 rpm · 95.493 N·m = 10 kW, 4000 rpm · 23.873 N·m = 10 kW: 사이는 모두 10 kW다
    const m = { kw: null, eff: null, nm: null, table: [[4000, 23.8732], [1000, 95.493]] as [number, number][] };
    expect([200, 1000, 2000, 4000, 8000].map((n) => [limitAt(m, n).kw.toFixed(2), limitAt(m, n).nm.toFixed(1), limitAt(m, n).fast])).toEqual([['2.00', '95.5', false], ['10.00', '95.5', false], ['10.00', '47.7', false], ['10.00', '23.9', false], ['10.00', '11.9', true]]);
  });

  it('한도의 두 배면 이송은 반이 아니라 2^(1 ÷ 0.75)분의 1이다: 칩이 얇아지면 저항이 커진다', () => {
    expect([feedFor(2, { kc: 1, mc: null }), feedFor(2, STEEL).toFixed(4)]).toEqual([0.5, '0.3969']);
    expect(loadOf({ kw: 3, nm: 10, newton: 900 }, { kw: 6, nm: 40, fast: false }, 1000)).toEqual({ times: 0.9, what: 'newton' });
    expect(loadOf({ kw: 3, nm: 10, newton: 900 }, { kw: Infinity, nm: Infinity, fast: false }, null)).toBeNull();
  });

  it('이송 고치기에 걸면 넘는 데가 한도 안으로 내려온다. 처음 F는 넘지 않는다', () => {
    const { nc, b, c } = mill('S2000 M3\nG0 X-10. Y0. Z5.\nZ-4.\nG1 X70. F800.\n', { kind: 'flat', diameter: 10 }, 4);
    const cap = Float32Array.from(c.of, (k) => (k < 0 ? Infinity : feedFor((powerOf(c.cuts[k]!, STEEL).kw * c.cuts[k]!.over) / 0.6, STEEL)));
    const ask: FeedAsk = { over: false, base: 'usual', chip: true, step: 0.25, lead: 3, limits: new Map([[1, { min: 50, max: null, air: null }]]), guessed: false, skip: new Map(), mm: 1 };
    const made = (more: Partial<FeedAsk>): string => {
      const plan = run(planFeeds(nc as never, b, { ...ask, ...more }));
      if ('ok' in plan) return plan.whys[0]!.text;
      const r = run(makeFeeds(nc as never, nc.source.bytes, plan));
      if (!r.ok) return r.whys[0]!.text;
      const top = b.move.reduce((n, _, p) => Math.max(n, b.state[p] === 2 ? r.made.want[p]! / cap[p]! / 800 : 0), 0);
      return top <= 1.0001 && r.made.want.every((v) => v <= 800) ? '한도 안' : `${top}배`;
    };
    expect([made({}), made({ cap })]).toEqual(['넣은 한도 안에서 바꿀 F가 없습니다.', '한도 안']);
  });
});

// ── 선반 ──
const lathe = (text: string, tools: TurnToolTable, more: Partial<TurnInput> = {}): { nc: Nc; engine: TurnEngine; input: TurnInput } => {
  const nc = read(text, { lathe: true });
  const line = (i: number): string => sourceLine(nc.source, i);
  const rows = turnToolRows(nc, line, nc.source.lineCount, tools);
  const m = nc.moves;
  const input: TurnInput = { moves: { count: m.count, kind: m.kind, points: turnPoints(nc, rows), tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep }, speed: cutSpeeds(m, nc.arcs, nc.timeline, nc.pace?.extra), feed: turnFeeds(m), spins: turnSpins(nc), jobs: turnJobs(nc, line).at, threads: Int32Array.from(nc.threads ?? []), tools: rows.map((r) => ({ number: r.number, tool: r.tool })), stock: { outer: 25, inner: 0, back: -60, front: 0 }, guess: false, comp: null, tol: 0.01, ...more };
  const engine = new TurnEngine(input, false);
  engine.advance({ move: m.count, frac: 0 });
  return { nc, engine, input };
};

describe('선반', () => {
  const at = (r: ReturnType<typeof lathe>): PowerCuts => turnCuts(r.engine.facts.bites!, r.nc.moves, { feed: r.input.feed, spins: r.input.spins!, inch: false }, () => ({ teeth: 0, drill: 0, kappa: 90, force: null, dia: 0, wide: () => 0 }));

  it('외경: 지름 50을 절입 2 · 이송 0.2로 깎으면 힘은 kc · 2 · 0.2이고, 주속 일정이면 그 X의 회전수로 셈한다', () => {
    const kc = 2000 * 0.2 ** -0.25;
    const body = 'G0 X46. Z2.\nG1 Z-40. F0.2\nG0 X60.\nM30\n';
    const flat = most(at(lathe(`G21 G99\nT0101\nG97 S1000 M3\n${body}`, { 1: { kind: 'turn', tip: 4, r: 0.4 } }, { bites: true })), STEEL);
    // 걷어 낸 살의 가운데 지름 48: vc = π · 48 · 1000 ÷ 1000 = 150.8 m/분
    expect(near(flat, { newton: kc * 0.4, kw: (kc * 0.4 * 150.796) / 60000, nm: (kc * 0.4 * 24) / 1000 }, 0.005)).toEqual([]);
    // 635차: 3D에 칠할 토막은 적힌 길 위에 있고, 이어서 끝까지 간다
    const { path } = lathe(`G21 G99\nT0101\nG97 S1000 M3\n${body}`, { 1: { kind: 'turn', tip: 4, r: 0.4 } }, { bites: true }).engine.facts.bites!;
    expect([path.filter((x, k) => k % 2 === 0 && Math.abs(x - 23) > 1e-9), path[1]! < 2, path.at(-1), path.every((x, k) => k % 4 !== 1 || k < 4 || Math.abs(x - path[k - 2 + 0]!) < 1e-9)]).toEqual([[], true, -40, true]);
    const css = lathe(`G21 G99\nT0101\nG50 S1200\nG96 S150 M3\n${body}`, { 1: { kind: 'turn', tip: 4, r: 0.4 } }, { bites: true });
    expect(Math.round(at(css).cuts[20]!.spin)).toBe(Math.round((150 * 1000) / (Math.PI * 46)));
  });

  it('척과 심압대에 드는 줄: 날 · 홀더 · 급속까지. 넣지 않으면 보지 않는다', () => {
    const text = 'G21 G99\nT0101\nG97 S1000 M3\nG0 X46. Z2.\nG1 Z-41. F0.2\nG0 X200.\nZ-45.\nZ10.\nX10.\nM30\n';
    const hold: TurnHold = { chuck: { r: 80, z: -40 }, tail: { r: 15, z: 20, away: null } };
    const hits = (wide: number, more: Partial<TurnHold> = {}): string[] => {
      const { nc, engine } = lathe(text, { 1: { kind: 'turn', tip: 4, r: 0.8, wide } }, { hold: { ...hold, ...more } });
      return engine.facts.holds!.map((x) => `${nc.moves.line[x.move]! + 1} ${x.on} ${x.part} ${x.depth.toFixed(2)}`);
    };
    // 노즈의 왼쪽 끝이 −41까지 가므로 조에 1 든다. X200으로 물러난 뒤 −45로 가는 급속은 척(반지름 80) 밖이다
    expect(hits(0)).toEqual(['5 chuck edge 1.00', '6 chuck edge 1.00']);
    // 폭 25인 홀더는 Z10에서 35까지 뻗는다: 심압대(앞 끝 20, 반지름 15)에 반지름으로 10 든다
    expect(hits(25)).toEqual(['5 chuck edge 1.00', '6 chuck edge 1.00', '9 tail holder 10.00']);
    expect(hits(25, { tail: { ...hold.tail!, away: new Uint8Array(20).fill(1) }, chuck: null })).toEqual([]);
    expect(lathe(text, {}).engine.facts.holds).toBeUndefined();
  });
});
