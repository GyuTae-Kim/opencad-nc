/**
 * 637차: 깎은 면의 이론 거칠기(src/finish.ts · src/finish-turn.ts · src/finish-mill.ts)와 F만 낮춘 글(src/finish-feeds.ts). 답은 모두 원과 직각삼각형으로 손셈한 것이다.
 * 날의 자취를 직접 겹쳐 잰 무작위 견줌은 README 637차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { makeFeeds, sameButFeed } from '../src/feeds';
import { RA_OF_RZ, coneRidge, cusp, ridge, stepFor, timesFor, type FinishResult } from '../src/finish';
import { facesFinish } from '../src/finish-faces';
import { feedDown, planFinish } from '../src/finish-feeds';
import { millFinish } from '../src/finish-mill';
import { turnFinish } from '../src/finish-turn';
import { FLAG_PER_REV } from '../src/model';
import { faceBack, faceRows } from '../src/sim/face';
import { simToolRows, usedTools } from '../src/sim/setup';
import { TurnEngine } from '../src/sim/turn';
import { turnComp, turnFeeds, turnPoints, turnSpins, turnToolRows } from '../src/sim/turn-setup';
import { turnLoops } from '../src/sim/turn-shape';
import { sourceLine } from '../src/text';

const run = <T>(g: Generator<unknown, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const parse = (text: string, lathe: boolean) => parseForView('a.nc', new TextEncoder().encode(text), { dialect: 'fanuc', lathe, steps: true } as never).nc!;
type Nc = ReturnType<typeof parse>;
const movesOf = (nc: Nc) => ({ count: nc.moves.count, kind: nc.moves.kind, points: nc.moves.points, tool: nc.moves.tool, flags: nc.moves.flags, arc: nc.moves.arc, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep });
function lathe(nc: Nc): FinishResult {
  const rows = turnToolRows(nc, (i) => sourceLine(nc.source, i), nc.source.lineCount, {});
  const { moves: m } = nc;
  const moves = { ...movesOf(nc), points: turnPoints(nc, rows) };
  const comp = turnComp(nc, rows, 0.0005);
  const engine = new TurnEngine({ moves, speed: new Float32Array(m.count).fill(100), feed: turnFeeds(m), jobs: Int32Array.of(0), threads: Int32Array.from(nc.threads ?? []), tools: rows.map((r) => ({ number: r.number, tool: r.tool })), stock: { outer: 25, inner: 0, front: 1, back: -60 }, guess: false, comp, tol: 0.01 } as never, false);
  while (!engine.advance({ move: m.count, frac: 0 }));
  return run(turnFinish({ loops: turnLoops(engine.solid, 0.001), moves, comp, tools: new Map(rows.filter((r) => !r.thread).map((r) => [r.number, r.tool])), feed: turnFeeds(m), perMin: Float32Array.from(m.feed, (f, i) => (m.flags[i]! & FLAG_PER_REV ? 0 : f)), spins: turnSpins(nc), threads: nc.threads ?? [], inch: false }));
}
function mill(nc: Nc): FinishResult {
  const rows = simToolRows({ tools: nc.tools, units: nc.units, used: usedTools(nc.moves.tool, nc.moves.count), lineAt: (i) => sourceLine(nc.source, i), lineCount: nc.source.lineCount }, {});
  return run(millFinish({ moves: movesOf(nc), feed: (i) => nc.moves.feed[i]!, spin: (i) => nc.moves.spindle[i]!, tools: new Map(rows.map((r) => [r.number, { tool: r.tool, sure: r.diameterFrom !== 'default', teeth: r.teeth }])), stock: { min: [-60, -60, -30], max: [60, 60, 0] }, inch: false }));
}
/** 줄 · 면 · µm(면마다 가장 거친 것) */
const say = (nc: Nc, r: FinishResult): string[] => {
  const by = new Map<string, number>();
  for (const list of r.spots.values()) for (const t of list) by.set(`${nc.moves.line[t.move]! + 1} ${t.what}`, Math.max(by.get(`${nc.moves.line[t.move]! + 1} ${t.what}`) ?? 0, t.h));
  return [...by].map(([k, h]) => `${k} ${(h * 1000).toFixed(2)}`);
};
const um = (r: number, s: number): string => ((r - Math.sqrt(r * r - (s * s) / 4)) * 1000).toFixed(2);
const HEAD = (g = 'G99', s = 'G97 S800 M3'): string => `%\nO1\nG21 G40 G18 ${g}\nT0101 (CNMG120408 OD)\n${s}\n`;
const END = 'G0 X100. Z100.\nM30\n%\n';
const turned = (text: string): string[] => {
  const nc = parse(text, true);
  return say(nc, lathe(nc));
};

describe('이론 거칠기의 식', () => {
  it('곧은 길 · 볼록 · 오목, 반지름이 다른 두 원, 되는 이송과 옆 폭', () => {
    // 원이 닿지 않으면 끝이 없다. 볼록한 면은 (R − r)/R, 오목한 면은 (R + r)/R배쯤이다
    expect([ridge(0.8, 0.2), ridge(0.8, 1.7), ridge(0.8, 0.2, 8) / ridge(0.8, 0.2), ridge(0.8, 0.2, -8) / ridge(0.8, 0.2)].map((v) => Number(v.toFixed(3)))).toEqual([0.006, Infinity, 0.9, 1.1]);
    expect([cusp(5, 5, 0.5) - ridge(5, 0.5), cusp(5, 3, 1.5)]).toEqual([expect.closeTo(0, 12), 0]);
    const ball = { move: 0, what: 'ball' as const, r: 5, s: 0.4, rho: 0, p: 0.5, r2: 5, cut: 0, along: 5, h: 0, at: [0, 0, 0] as [number, number, number] };
    // 8 µm: √(4(25 − 4.992²) − 0.25) = 0.2641. 5 µm는 폭 0.5만으로 넘는다: 이송 0.4에서 되는 폭은 없다
    expect([timesFor(ball, 0.008) * 0.4, timesFor(ball, 0.005), stepFor(ball, 0.005)]).toEqual([expect.closeTo(Math.sqrt(4 * (25 - 4.992 ** 2) - 0.25), 4), 0, expect.closeTo(Math.sqrt(4 * (25 - 4.995 ** 2) - 0.16), 4)]);
    expect([Number((1 / RA_OF_RZ).toFixed(2)), feedDown(0.14297, true, false), feedDown(114.4, false, false)]).toEqual([3.9, 0.142, 114]);
  });
});

describe('선반의 이론 거칠기', () => {
  it('원통 · 테이퍼 · 턱은 길을 따라 잰 이송으로. 다듬기가 닿지 않은 데와 더 깊이 지난 데는 남은 것으로', () => {
    expect(turned(`${HEAD()}G0 X40. Z2.\nG1 Z-20. F0.2\nX46. Z-30.\nX52.\n${END}`).sort()).toEqual([`7 od ${um(0.8, 0.2)}`, `8 taper ${um(0.8, 0.2)}`, `9 face ${um(0.8, 0.2)}`]);
    expect(turned(`${HEAD()}G0 X41. Z2.\nG1 Z-30. F0.4\nX52.\nG0 Z2.\nX40.\nG1 Z-15. F0.1\nX52.\n${END}`).filter((t) => t.includes('od')).sort()).toEqual([`11 od ${um(0.8, 0.1)}`, `7 od ${um(0.8, 0.4)}`]);
    expect(turned(`${HEAD()}G0 X40. Z2.\nG1 Z-20. F0.1\nX52.\nG0 Z2.\nX39.\nG1 Z-20. F0.3\nX52.\nG0 Z2.\nX39.\nG1 Z-20. F0.4\nX52.\n${END}`).filter((t) => t.includes('od'))).toEqual([`11 od ${um(0.8, 0.3)}`]);
  });

  it('654차: 뒤의 공구가 골의 꼭대기만 깎고 지나가면, 남은 골은 둘의 거리에 그 공구의 골을 더한 것이고 「그보다 높지 않음」으로 적는다', () => {
    // ⌀40을 F0.8로(골 103 µm) 지난 뒤, 0.05 위를 F0.1로 지난다
    const nc = parse(`${HEAD()}G0 X40. Z2.\nG1 Z-30. F0.8\nX52.\nG0 Z2.\nX40.1\nG1 Z-30. F0.1\nX52.\n${END}`, true);
    const list = [...lathe(nc).spots.values()].flat().filter((t) => t.what === 'od' && nc.moves.line[t.move] === 6);
    expect(list.map((t) => [nc.moves.line[t.move]! + 1, Number((t.h * 1000).toFixed(1)), !!t.most])).toEqual([[7, Number((50 + Number(um(0.8, 0.1))).toFixed(1)), true]]);
    expect([timesFor(list[0]!, 0.06), timesFor(list[0]!, 0.04) < 1]).toEqual([1, true]);
  });
  it('주속 일정에 분당 이송이면 지름과 막힌 회전수에 따라 달라지고, 회전당 이송은 그대로다. 보정을 켠 원호는 볼록과 오목이 다르다', () => {
    const css = (g: string, cap: number, f: string): string => turned(`${HEAD(g, `G50 S${cap}\nG96 S100 M3`)}G0 X40. Z2.\nG1 Z-20. F${f}\nX52.\n${END}`).find((t) => t.includes('od'))!;
    expect([css('G98', 500, '100.'), css('G98', 5000, '100.'), css('G99', 500, '0.15')]).toEqual([`8 od ${um(0.8, 0.2)}`, `8 od ${um(0.8, 100 / (100000 / (Math.PI * 40)))}`, `8 od ${um(0.8, 0.15)}`]);
    const [a, b] = [0.1 / 4.2, 0.1 / 3.8];
    const hollow = 5 - (4.2 * Math.cos(a) + Math.sqrt(0.64 - (4.2 * Math.sin(a)) ** 2));
    const round = 3.8 * Math.cos(b) - Math.sqrt(0.64 - (3.8 * Math.sin(b)) ** 2) - 3;
    expect(turned(`${HEAD()}G0 X20. Z2.\nG42 G1 X20. Z1. F0.2\nZ-10.\nG2 X30. Z-15. R5.\nG1 X34.\nG3 X40. Z-18. R3.\nG1 Z-30.\nG40 X52.\n${END}`).filter((t) => t.includes('arc'))).toEqual([`9 arc ${(hollow * 1000).toFixed(2)}`, `11 arc ${(round * 1000).toFixed(2)}`]);
  });

  it('노즈 R을 모르는 날과 나사, 홈은 셈하지 않고 까닭을 말한다', () => {
    const lacks = (text: string): string[] => [...lathe(parse(text, true)).lacks.keys()].sort();
    expect(lacks(`${HEAD().replace('CNMG120408 ', '')}G0 X40. Z2.\nG1 Z-20. F0.2\nX52.\n${END}`)).toEqual(['sharp']);
    expect(lacks(`${HEAD()}G0 X40. Z2.\nG1 Z-30. F0.2\nX52.\nG0 X100. Z100.\nT0303 (GROOVE 3MM)\nG97 S500 M3\nG0 X44. Z-30.\nG1 X36. F0.05\nX44.\nG0 X100. Z100.\nT0404 (THREAD)\nG97 S500 M3\nG0 X44. Z4.\nG92 X39. Z-20. F1.5\n${END}`)).toEqual(expect.arrayContaining(['thread', 'wide']));
  });
});

describe('밀링의 이론 거칠기', () => {
  const M = (tool: string, body: string): Nc => parse(`%\nO1\n(T1 ${tool})\nG21 G90 G17 G54 G40\nT1 M6\nS1000 M3\n${body}G0 Z50.\nM30\n%\n`, false);
  const rows = (p: number, n: number, z = (_: number): string => '-2.', f = 200): string => Array.from({ length: n }, (_, k) => `G0 X-20. Y${(k * p).toFixed(2)}\nG1 Z${z(k)} F${f}\nX20.\nG0 Z2.\n`).join('');

  it('벽은 날 하나의 이송, 같은 벽을 여러 번 돌면 고운 것. 안쪽 원호는 벌어진다. 날 수를 모르면 지어내지 않는다', () => {
    const lap = (f: number): string => `G0 X-10. Y-10. Z2.\nG1 Z-5. F${f}\nX10.\nY10.\nX-10.\nY-10.\n`;
    const nc = M('D=10. CR=0. 4 FLUTE - FLAT END MILL', `${lap(400)}${lap(200)}`);
    expect([...new Set(say(nc, mill(nc)).map((t) => t.replace(/^\d+ /, '')))]).toEqual([`wall ${um(5, 0.05)}`]);
    const blind = mill(M('D=10. CR=0. - FLAT END MILL', lap(400)));
    expect([blind.spots.size, blind.lacks.has('teeth'), blind.lacks.has('flat')]).toEqual([0, true, true]);
    const ring = M('D=10. CR=0. 4 FLUTE - FLAT END MILL', 'G0 X15. Y0. Z2.\nG1 Z-5. F1600\nG3 I-15. J0.\n');
    const a = 0.2 / 15;
    expect(say(ring, mill(ring))).toContain(`9 wall ${((20 - (15 * Math.cos(a) + Math.sqrt(25 - (15 * Math.sin(a)) ** 2))) * 1000).toFixed(2)}`);
  });

  it('볼의 폭은 면을 따라 잰 것이다. 가로지르는 길이 있으면 남은 데만, 폭이 반지름보다 넓으면 말하지 않는다', () => {
    const ball = 'D=10. CR=5. 2 FLUTE - BALL END MILL';
    const inner = (nc: Nc): string[] => [...new Set(say(nc, mill(nc)).filter((t) => t.includes('ball')).map((t) => t.replace(/^\d+ /, '')))];
    const four = (p2: number): string => `ball ${((5 - Math.sqrt(25 - (p2 + 0.01) / 4)) * 1000).toFixed(2)}`;
    // 평면 0.5, 45도에서 수평 0.5 → 0.7071
    expect([inner(M(ball, rows(0.5, 5))), inner(M(ball, rows(0.5, 5, (k) => (-10 - k * 0.5).toFixed(1))))]).toEqual([[four(0.25)], [four(0.5)]]);
    expect(mill(M(ball, rows(6, 2))).lacks.has('gap')).toBe(true);
    // 불 노즈 r2: 평평한 폭 6을 뺀 1이 골을 만든다
    const bull = M('D=10. CR=2. 4 FLUTE - BULL NOSE END MILL', rows(7, 3, undefined, 400));
    expect(say(bull, mill(bull)).filter((t) => t.includes('side')).map((t) => Number(t.split(' ')[2]) > (2 - Math.sqrt(3.75)) * 1000)).toEqual([true, true, true]);
  });

  it('662차: 불 노즈의 옆 골은 날과 날의 가운데에서 축까지의 거리로 잰다. 평평한 데끼리 거의 맞닿아도, 원호를 도는 길의 바깥에서도 작게 말하지 않는다', () => {
    // 골의 꼭대기는 축에서 평평한 데(1.5)보다 겹침의 반만큼 더 나가고, 날 사이의 반만큼 비켜 있다
    const want = (half: number, side: number): number => ((d) => (0.5 - Math.sqrt(0.25 - d * d)) * 1000)(Math.hypot(1.5 + side, half) - 1.5);
    const high = (body: string): number[] => ((nc) => [...mill(nc).spots.values()].flat().filter((t) => t.what === 'side').map((t) => t.h * 1000))(M('D=4. CR=0.5 1 FLUTE - BULL NOSE END MILL', body));
    expect([...high(rows(3.05, 3, undefined, 300)), ...high(rows(3.01, 2, undefined, 900))]).toEqual([...Array(3).fill(expect.closeTo(want(0.15, 0.025), 4)), ...Array(2).fill(expect.closeTo(want(0.45, 0.005), 4))]);
    // 반지름 4와 7.05를 도는 두 길: 그 사이의 골(5.525)에서 안쪽 길의 날 사이는 √(5.525 ÷ 4)배 벌어진다
    const ring = (q: number): string => `G0 X${q} Y0. Z2.\nG1 Z-3. F300\nG3 I${-q} J0.\nG0 Z2.\n`;
    expect(Math.max(...high(ring(4) + ring(7.05)))).toBeCloseTo(want(0.15 * Math.sqrt(5.525 / 4), 0.025), 1);
  });

  it('오목하게 휜 길은 원호로 적으나 짧은 직선으로 이으나 같은 값이다. 가로지르는 길의 날 자국만큼은 깎이지 않은 것으로 본다', () => {
    const [ball, r, turn] = ['D=10. CR=5. 4 FLUTE - BALL END MILL', 10, 0.3];
    const at = (t: number): string => `X${(r * Math.sin(t)).toFixed(5)} Z${(-3 - r * Math.cos(t)).toFixed(5)}`;
    const pass = (y: number, body: string): string => `G0 ${at(-turn).split(' ')[0]} Y${y}\nG1 ${at(-turn).split(' ')[1]} F100\n${body}G0 Z5.\n`;
    const high = (nc: Nc, kind = 'ball'): number => Math.max(...[...mill(nc).spots.values()].flat().filter((t) => t.what === kind && t.p > 0).map((t) => t.h)) * 1000;
    const chords = Array.from({ length: 30 }, (_, k) => `G1 ${at(-turn + ((k + 1) * 2 * turn) / 30)} F1200\n`).join('');
    const [arc, line] = [`G18 G2 ${at(turn)} R${r}. F1200\nG17\n`, chords].map((b) => high(M(ball, [0, 0.6, 1.2].map((y) => pass(y, b)).join(''))));
    // 폭 0.6, 날 하나에 0.3 · 가운데 길 10이면 겉은 15: 0.3² × 1.5
    const want = (5 - Math.sqrt(25 - (0.36 + 0.09 * 1.5) / 4)) * 1000;
    expect([arc! / want, line! / want]).toEqual([expect.closeTo(1, 2), expect.closeTo(1, 1)]);
    // 같은 폭으로 엇갈린 두 가족: 골의 꼭대기는 폭만의 높이 아래로 내려가지 않는다
    const cross = Array.from({ length: 9 }, (_, k) => `G0 X${(k * 0.6 - 2.4).toFixed(1)} Y-3.\nG1 Z-2. F1200\nY4.\nG0 Z2.\n`).join('');
    const both = M(ball, `${Array.from({ length: 5 }, (_, k) => `G0 X-3. Y${(k * 0.6).toFixed(1)}\nG1 Z-2. F1200\nX3.\nG0 Z2.\n`).join('')}${cross}`);
    expect(high(both)).toBeGreaterThanOrEqual((5 - Math.sqrt(25 - 0.09)) * 1000 - 1e-6);
    // 긴 길을 촘촘히 가로질러도 가로지르는 길 사이마다의 봉우리를 놓치지 않는다
    const lines = (n: number, f: (v: string) => string): string => Array.from({ length: n }, (_, k) => f(((k - (n - 1) / 2) * 0.25).toFixed(3))).join('');
    const net = lines(9, (v) => `G0 X${v} Y-8.\nG1 Z-2. F600\nY8.\nG0 Z2.\n`) + lines(73, (v) => `G0 X-3. Y${v}\nG1 Z-2. F600\nX3.\nG0 Z2.\n`);
    expect(high(M(ball, net))).toBeGreaterThanOrEqual((5 - Math.sqrt(25 - 0.125 ** 2)) * 1000 - 1e-6);
    // 길을 짧은 조각으로 이어도 조각마다 본다: 폭 0.6에 가로지르는 폭 0.5, 한 군데만 0.58
    const at5 = [-2, -1.5, -1, -0.5, 0.08, 0.58, 1.08, 1.58, 2.08];
    const steps = (from: number, to: number, f: (v: string) => string): string => Array.from({ length: 20 }, (_, k) => f((from + ((to - from) * (k + 1)) / 20).toFixed(3))).join('');
    const short = [0, 0.6, 1.2].map((y) => `G0 X-1.9 Y${y}\nG1 Z-2. F6\n${steps(-1.9, 1.9, (v) => `X${v}\n`)}G0 Z2.\n`).join('') + at5.map((x) => `G0 X${x} Y-2.\nG1 Z-2. F6\n${steps(-2, 3, (v) => `Y${v}\n`)}G0 Z2.\n`).join('');
    expect(high(M(ball, short)) / ((5 - Math.sqrt(25 - 0.29 ** 2)) * 1000)).toBeCloseTo(1, 2);
  });

  it('네모난 고리의 귀에서는 골이 대각선을 따라 더 높다', () => {
    const loop = (q: number): string => `G0 X${q} Y0.\nG1 Z-3. F40\nX${q} Y${q}\nX${-q} Y${q}\nX${-q} Y${-q}\nX${q} Y${-q}\nX${q} Y0.\nG0 Z2.\n`;
    const nc = M('D=10. CR=5. 2 FLUTE - BALL END MILL', [1, 2, 3, 4].map(loop).join(''));
    const corner = Math.max(...[...mill(nc).spots.values()].flat().filter((t) => nc.moves.line[t.move]! > 25 && t.what === 'ball' && t.at[0]! > 3).map((t) => t.p / 2));
    // 안쪽 귀에서 x만큼 간 점이 바깥 길에서 1 − x/√2: x = 1 ÷ (1 + 1/√2)
    expect(corner).toBeCloseTo(1 / (1 + Math.SQRT1_2), 2);
  });
});

describe('V날의 옆면과 기울인 면(639차)', () => {
  const HEAD2 = '%\nO1\n(T1 D=10. CR=0. 4 FLUTE - FLAT END MILL)\n(T2 D=12. CR=0. 4 FLUTE - FLAT END MILL)\nG21 G90 G17 G54 G40\nT1 M6\nS1000 M3\n';
  const up = { min: [-60, -60, -30], max: [60, 60, 0] };
  /** 면마다 [줄 · 면 · µm]. clip = 똑바로 선 면의 소재(한 이동의 두 벽을 따로 보려고) */
  function sides(text: string, own: typeof up, clip = up): string[] {
    const nc = parse(text, false);
    const rows = simToolRows({ tools: nc.tools, units: nc.units, used: usedTools(nc.moves.tool, nc.moves.count), lineAt: (i) => sourceLine(nc.source, i), lineCount: nc.source.lineCount }, {});
    const list = faceRows(nc.moves, nc.faces!).rows.map(({ id, face }) => ({ id, back: id ? faceBack(face) : null, frame: face.frame ? Float64Array.from(face.frame) : null, stock: id ? own : clip, joined: true }));
    return say(nc, run(facesFinish({ moves: { ...movesOf(nc), line: nc.moves.line }, feed: (i) => nc.moves.feed[i]!, spin: (i) => nc.moves.spindle[i]!, tools: new Map(rows.map((r) => [r.number, { tool: r.tool, sure: true, teeth: r.teeth }])), inch: false }, nc.faces!, list, list.length > 1 ? up : null)));
  }

  it('V날의 옆면은 벽과 만나는 데의 반지름으로, 끝까지 파고든 홈은 까닭으로', () => {
    // 반지름 1, 날 하나에 0.05: 두 원뿔이 만나는 선까지 √(1 + 0.025²) − 1
    expect([coneRidge(1, 0.05), coneRidge(1, 0.05, -20) > coneRidge(1, 0.05), coneRidge(1, 0.05, 20) < coneRidge(1, 0.05)]).toEqual([expect.closeTo(Math.hypot(1, 0.025) - 1, 12), true, true]);
    const nc = (low: number): Nc => parse(`${HEAD2.replace('(T2 D=12. CR=0. 4 FLUTE - FLAT END MILL)', '(T2 D=12. 2 FLUTE - CHAMFER MILL)')}G0 X-40. Y5. Z2.\nG1 Z-12. F1000\nX40.\nG0 Z20.\nT2 M6\nS3000 M3\nG0 X-40. Y${10 - low}. Z2.\nG1 Z-${low + 1}. F300\nX40.\nG0 Z20.\nM30\n%\n`, false);
    const [one, tip] = [nc(1), nc(0)].map((x) => [say(x, mill(x)).filter((t) => t.includes('chamfer')), mill(x).lacks.has('cone')]);
    expect([one, tip]).toEqual([[[`16 chamfer ${((Math.hypot(1, 0.025) - 1) * Math.SQRT1_2 * 1000).toFixed(2)}`], false], [[], true]]);
  });

  it('기울인 평면에서는 똑바로 선 것과 같은 값이고, 5도씩 나뉜 원호의 벽도 원호로 본다', () => {
    const tilted = (body: string): string[] => sides(`${HEAD2}G68.2 X5. Y0. Z0. I30. J40. K0.\nG53.1\nG0 X0. Y0. Z50.\n${body}G0 Z50.\nG69\nM30\n%\n`, up);
    const a = 0.2 / 15;
    expect(tilted('G0 X15. Y0. Z2.\nG1 Z-5. F1600\nG3 I-15. J0.\n')).toContain(`13 wall ${((20 - (15 * Math.cos(a) + Math.sqrt(25 - (15 * Math.sin(a)) ** 2))) * 1000).toFixed(2)}`);
    expect(tilted('G0 X-40. Y0. Z2.\nG1 Z-5. F400\nX40.\n')).toEqual([`13 wall ${um(5, 0.1)}`]);
  });

  it('위에서 판 홈의 벽은 옆면을 깎아 없앴으면 빠지고, 일부라도 남았으면 남는다', () => {
    const slot = 'G0 X0. Y0. Z50.\nX45. Y-70.\nZ-5.\nG1 Y70. F400\nG0 Z50.\n';
    // 옆 커터의 지름은 12: 높이 -2.5에서는 벽(-5 ~ 0)을 모두, -10에서는 아래만 지난다. 부품의 X 60에서 안으로 12
    const side = (z: number, deep: number): string => `T2 M6\nS1000 M3\nG68.2 X60. Y0. Z0. I90. J90. K0.\nG53.1\nG0 X0. Y0. Z50.\nX-80. Y${z}\nZ-${deep}.\nG1 X80. F400\nG0 Z50.\nG69\nG0 A0. B0. C0.\n`;
    const right = { min: [45, -60, -30], max: [60, 60, 0] };
    const face = { min: [-60, -30, -120], max: [60, 0, 0] };
    const walls = (z: number, deep: number): boolean => sides(`${HEAD2}${slot}${side(z, deep)}M30\n%\n`, face, right).includes(`11 wall ${um(5, 0.1)}`);
    expect([walls(-2.5, 12), walls(-10, 12), walls(-2.5, 8)]).toEqual([false, true, true]);
  });
});

describe('F만 낮춘 글', () => {
  const fixed = (text: string, most: number, turn = true): string[] => {
    const nc = parse(text, turn);
    const r = turn ? lathe(nc) : mill(nc);
    const times = new Map([...r.spots].map(([i, l]) => [i, Math.min(...l.map((t) => timesFor(t, most)))]));
    const p = run(planFinish(nc as never, times, true));
    const made = run(makeFeeds(nc as never, new TextEncoder().encode(text), p.plan));
    if (!made.ok) return [made.whys[0]!.text, ...new Set(p.kept.values())];
    const out = new TextDecoder().decode(made.made.bytes);
    const same = run(sameButFeed(nc as never, parse(out, turn) as never, made.made, p.marks, p.plan, p.ask));
    if ('text' in same) return [same.what];
    const was = text.split('\n');
    return out.split('\n').flatMap((t, i) => (t === was[i] ? [] : [`${i + 1}: ${t}`]));
  };

  it('넘는 줄의 F만 버림해 낮추고, 물려받던 줄에는 처음 F를 되돌린다. 다듬질 사이클은 윤곽 줄을 고친다', () => {
    // Rz 3.2 µm · r 0.8: 2√(0.8² − 0.7968²) = 0.14297. 뒤 공구는 노즈 0.4라 0.101
    expect(fixed(`${HEAD()}G0 X40. Z2.\nG1 Z-20. F0.2\nX46. Z-30.\nZ-35. F0.1\nX52.\n${END}`, 0.0032)).toEqual(['7: G1 Z-20. F0.142']);
    expect(fixed('%\nO1\nG21 G40 G18 G99\nT0101 (CNMG120408 OD)\nG97 S800 M3\nG0 X52. Z2.\nG71 U2. R1.\nG71 P10 Q20 U0.4 W0.1 F0.3\nN10 G0 X20.\nG1 Z-10. F0.25\nX30. Z-20.\nX40.\nN20 G1 X52. Z-22.\nG70 P10 Q20 F0.1\nG0 X100. Z100.\nM30\n%\n', 0.0032)).toEqual(['10: G1 Z-10. F0.142']);
    expect(fixed(`${HEAD()}#1=0.2\nG0 X40. Z2.\nG1 Z-20. F#1\nX52.\n${END}`, 0.0032)).toEqual(['넣은 한도 안에서 바꿀 F가 없습니다.', 'value', 'none']);
  });
});
