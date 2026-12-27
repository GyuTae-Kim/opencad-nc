/**
 * 617차: 이송으로 허공을 지난 시간(src/sim/air.ts · air-mill.ts · turn-air.ts) — 길이는 프로그램에서 손으로 셈했다.
 * 여섯 배 고운 격자에서 한 걸음씩 깎아 본 것과 견준 무작위 프로그램은 README 617차 문단에 있다.
 */
import { describe, expect, it, vi } from 'vitest';
import { parseForView } from '../src/app/payload';
import type { NcPayload } from '../src/app/protocol';
import type { SimAir } from '../src/sim/air';
import { MillAir } from '../src/sim/air-mill';
import { SimEngine, type SimMoves } from '../src/sim/engine';
import { HeightGrid, gridFor } from '../src/sim/grid';
import { CutLoad, cutSpeeds, cutStages, type LoadInput } from '../src/sim/load';
import { prepareTool, type SimTool } from '../src/sim/tool';
import { TurnEngine, type TurnJob, type TurnTool } from '../src/sim/turn';
import { turnFeeds, turnJobs } from '../src/sim/turn-setup';
import { sourceLine } from '../src/text';
import { wholeMesh } from '../src/sim/whole';

const read = (text: string, o: object = { dialect: 'fanuc' }): NcPayload => parseForView('a.nc', new TextEncoder().encode(text), o).nc!;
const movesOf = ({ moves: m, arcs }: NcPayload): SimMoves => ({ count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: arcs.center, arcPlane: arcs.plane, arcSweep: arcs.sweep });
const loadInput = (nc: NcPayload): LoadInput => ({ speed: cutSpeeds(nc.moves, nc.arcs, nc.timeline), marks: Float64Array.of(0, nc.moves.count), stages: cutStages(nc.moves, nc.breaks?.at), mm: nc.units === 'inch' ? 1 / 25.4 : 1 });
const tool = (kind: SimTool['kind'], diameter: number): SimTool => ({ kind, diameter, corner: 0, angle: 118 });
const FLAT = { 1: tool('flat', 10) };
const HEAD = 'G21 G90 G17\nT1 M6\nG54\nS3000 M3\n';

/** 소재 100 × 60 × 20, 칸 1. halts = 재생하듯 이동마다 이만큼씩 나눠 가고 한 번 되감는다 */
function mill(text: string, tools: Record<number, SimTool> = FLAT, halts = 0, scale = 1): { nc: NcPayload; air: SimAir } {
  const nc = read(text);
  const T = new Map(Object.entries(tools).map(([n, t]) => [Number(n), prepareTool(t)]));
  const of = (n: number) => T.get(n)!;
  const grid = new HeightGrid(gridFor({ min: [0, 0, -20 * scale], max: [100 * scale, 60 * scale, 0] }, 100));
  const e = new SimEngine(movesOf(nc), grid, of, { rapidTol: 0.01 * scale });
  e.load = new CutLoad(movesOf(nc), grid, of, loadInput(nc));
  for (let i = 0; halts && i < nc.moves.count; i++) {
    for (let f = halts; f < 1; f += halts) e.advance({ move: i, frac: f });
    if (i === nc.moves.count >> 1) e.advance({ move: 1, frac: 0 });
  }
  e.advance({ move: nc.moves.count, frac: 0 });
  return { nc, air: e.load.result().air! };
}
/** 허공의 길마다 「줄 길이 거리 방향」. 길이는 칸 하나, 거리는 마지막 자리에서 어림한다 */
const spans = ({ nc, air }: { nc: NcPayload; air: SimAir }): string[] =>
  air.spans
    .flat()
    .sort((a, b) => a.move - b.move || a.along - b.along)
    .map((s) => `${nc.moves.line[s.move]! + 1}번 ${Math.round(s.len)} ${s.gap === null ? '멂' : Math.round(s.gap * 2) / 2} ${['옆', '아래', '위'][s.way]}${s.again ? ' 다시' : ''}`);

describe('밀링에서 이송으로 허공을 지난 길', () => {
  it('623차: 거의 같은 자리를 도는 반원들은 지나온 이동과 하나씩 견주지 않고, 둥근 날도 마디마다 좁혀 가지 않는다', () => {
    // 가운데가 같고 반 바퀴마다 0.0005씩 커지는 반원 160개: 두 끝의 합이 모두 같다
    const ring = ['G0 X60. Y30. Z2.', 'G1 Z-2. F100.'];
    for (let k = 0, r = 10; k < 160; k++, r += 0.0005) ring.push(`G3 X${(50 + (k % 2 ? 1 : -1) * (r + 0.0005)).toFixed(4)} Y30. I${((k % 2 ? 1 : -1) * (r + 0.00025)).toFixed(5)} J0. F500.`);
    const proto = MillAir.prototype as unknown as Record<'alike' | 'span' | 'level', (...a: never[]) => unknown>;
    const spy = (['alike', 'span', 'level'] as const).map((k) => vi.spyOn(proto, k));
    try {
      mill(`${HEAD}${ring.join('\n')}\nG0 Z50.\nM30`);
      const alike = spy[0]!.mock.calls.length;
      mill(`${HEAD}${ring.join('\n')}\nG0 Z50.\nM30`, { 1: tool('ball', 10) });
      // 앞의 셈은 이동의 제곱의 반(12,720)이었다
      expect(alike).toBeLessThan(200);
      const [solved, all] = [spy[2]!.mock.results.filter((x) => x.value !== undefined).length, spy[2]!.mock.calls.length];
      expect(all).toBeGreaterThan(1000);
      expect(solved / all).toBeGreaterThan(0.95);
    } finally {
      for (const x of spy) x.mockRestore();
    }
  });

  it('시간이 새는 자리마다 줄 · 길이 · 거리가 손셈과 같다. 닿기 앞과 나온 뒤의 5 mm는 뺀다', () => {
    const bad: string[] = [];
    for (const [name, body, want, tools] of [
      ['높은 데서부터 이송으로 내려감', 'G0 X50. Y30.\nZ50.\nG1 Z-2. F100.\nX70. F500.\nG0 Z50.', ['7번 45 5 아래']],
      ['드릴의 R이 20 위', 'G0 X20. Y20. Z50.\nG98 G81 Z-10. R20. F100.\nX60.\nG80\nG0 Z50.', ['6번 15 5 아래', '7번 15 5 아래'], { 1: tool('drill', 8) }],
      ['이송으로 안전 높이까지(원호로 들어온 뒤)', 'G0 X20. Y30. Z2.\nG1 Z-2. F100.\nG3 X20. Y30. I6. J0.\nG1 Z50. F1000.\nG0 X0.', ['8번 47 3 위']],
      ['보링 G85가 이송으로 나온 구멍 밖', 'G0 X20. Y20. Z50.\nG98 G85 Z-10. R15. F100.\nG80\nG0 Z50.', ['6번 10 5 아래', '6번 10 5.5 위'], { 1: tool('drill', 8) }],
      ['소재보다 3 위를 지나는 층', 'G0 X-10. Y30. Z50.\nZ3.\nG1 X110. F500.\nG0 Z50.', ['7번 120 3 옆']],
      ['옮기기까지 모두 G1', 'G1 X10. Y10. Z50. F5000.\nX90. Y50.\nX10. Y10.\nG0 Z5.\nG1 Z-1. F100.\nG0 Z50.', ['6번 179 멂 옆']],
      ['앞 공구가 비운 데를 지남', 'G0 X-10. Y30. Z50.\nZ-5.\nG1 X100. F500.\nG0 Z50.\nT2 M6\nG0 X-10. Y30.\nZ-5.\nG1 X100. F300.\nG0 Z50.', ['12번 110 0 옆'], { 1: tool('flat', 20), 2: tool('flat', 6) }],
      // 642차: 반경 보정이 옮긴 길은 두 끝이 적은 자릿수만큼 어긋난다
      ['홈을 0.00005 어긋나게 되돌아옴', 'G0 X-7. Y30. Z50.\nZ-2.\nG1 X80. F500.\nX-7. Y30.00005\nG0 Z50.', ['8번 82 0 옆 다시']],
      ['홈을 그대로 되돌아옴', 'G0 X-7. Y30. Z50.\nZ-2.\nG1 X80. F500.\nX-7.\nG0 Z50.', ['8번 82 0 옆 다시']],
      ['짧은 접근뿐', 'G0 X20. Y20. Z2.\nG1 Z-2. F100.\nX80. F500.\nG1 Z2.\nG0 Z50.', []],
    ] as [string, string, string[], Record<number, SimTool>?][]) {
      const got = spans(mill(HEAD + body, tools));
      if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${name}: ${got.join(' / ')}`);
    }
    expect(bad).toEqual([]);
  });

  it('칸보다 얇은 다듬기는 허공이라 하지 않고 모른다고 센다. 칸보다 얕게 내려간 바닥은 깎은 것이다', () => {
    const twice = (y: string, z: string): string => `${HEAD}G0 X-7. Y30. Z50.\nZ-5.\nG1 X107. F600.\nG0 Z50.\nX-7. Y${y}\nZ${z}\nG1 X107. F600.\nG0 Z50.`;
    const [wall, floor, again] = [mill(twice('30.02', '-5.')), mill(twice('30.', '-5.01')), mill(twice('30.', '-5.'))];
    expect([spans(wall), spans(floor), spans(again)]).toEqual([[], [], ['11번 114 0 옆 다시']]);
    const [w, f] = [wall.air.tools[0]!, floor.air.tools[0]!];
    expect([w.touch > 9, wall.nc.moves.line[w.touchAt]! + 1, f.touch]).toEqual([true, 11, 0]);
  });

  it('두 마디 사이에 남은 얇은 벽과 가는 기둥을 지나거나 소재의 옆면에 두께 0으로 닿아 지나면 모른다고 센다. 벽이 없으면 허공이다(618차)', () => {
    // 폭 10의 홈 둘 사이에 두께 t를 남기고(칸은 1), 폭 6이 가로지른다. 두 홈의 깊이가 같으면 높이에는 흔적이 없다
    const slots = (t: number): string => `${HEAD}G0 X50.3 Y-7. Z50.\nZ-3.\nG1 Y67. F600.\nG0 Z50.\nX${60.3 + t} Y-7.\nZ-3.\nG1 Y67.\nG0 Z50.\nT2 M6\nG0 X50. Y30.\nZ-3.\nG1 X60. F600.\nG0 Z50.`;
    const post = `${HEAD}G0 X55.5 Y30.4 Z2.\nG1 Z-3. F200.\nG3 I-5.1 J0. F600.\nG0 Z50.\nT2 M6\nG0 X45.4 Y30.4\nZ-3.\nG1 X55.4 F600.\nG0 Z50.`;
    const side = `${HEAD}G0 X20. Y-5. Z50.\nZ-3.\nG1 X80. F600.\nG0 Z50.`;
    // 홈의 끝은 35.4인데 겉의 마디는 36부터 남았다: 소재 밖에서 그 사이를 0.46 깎는다
    const edge = `${HEAD}G0 X-7. Y30.4 Z50.\nZ-3.\nG1 X20. F600.\nG0 Z50.\nT2 M6\nG0 X-2.5 Y27.\nZ-3.\nG1 Y34.2 F600.\nG0 Z50.`;
    const of = (text: string): [number, boolean] => {
      const { air, nc } = mill(text, { 1: tool('flat', 10), 2: tool('flat', 6) });
      const last = air.tools.at(-1)!;
      return [air.spans.flat().filter((s) => s.tool === last.tool && nc.moves.line[s.move]! > 6).reduce((n, s) => n + Math.round(s.len), 0), last.touch > 0];
    };
    // 기둥은 날의 앞이 닿자마자 깎인다: 10에서 닿기 앞의 2, 기둥의 1, 나온 뒤의 5를 뺀 2가 허공이다
    expect([slots(0.4), slots(0.1), slots(-0.4), post, side, edge].map(of)).toEqual([[0, true], [0, true], [10, false], [2, true], [0, true], [0, true]]);
    // 벽을 한 번 지나갔으면 그 자리는 비었다: 다른 토막으로 다시 지나도 허공이다
    expect(of(slots(0.4).replace('G1 X60. F600.', 'G1 X60. F600.\nX50.1'))[0]).toBeGreaterThan(5);
  });

  it('위를 지나는 길의 거리는 마디 사이에 숨은 얇은 벽까지다. 옆에 더 멀리 보이는 살이 있어도 그렇다(639차)', () => {
    // 폭 12의 홈 둘이 Y 30.45 ~ 30.55에 높이 0의 벽을 남긴다. 지름 16이 2 위를 지난다: 옆의 남은 살까지는 4.5가 넘는다
    const slot = (y: number, z: number): string => `G0 X-10. Y${y} Z50.\nZ${z}.\nG1 X110. F500.\nG0 Z50.\n`;
    expect(spans(mill(`${HEAD}${slot(24.45, -4)}${slot(36.55, -4)}T2 M6\n${slot(30.5, 2)}M30`, { 1: tool('flat', 12), 2: tool('flat', 16) }))).toEqual(['16번 120 2 옆']);
  });

  it('두 홈 사이의 틈을 앞 가공이 이미 깎았으면 그 깊이까지 허공이고, 긴 이동은 깎고 지나간 마디를 뒤에서 닿았다고 세지 않는다(629차)', () => {
    const slot = (y: number, z: number, to: number): string => `G0 X-10. Y${y} Z50.\nZ${z}.\nG1 X${to}. F500.\nG0 Z50.\n`;
    const tools = { 1: tool('flat', 12), 2: tool('flat', 4) };
    // Y30.45 ~ 30.55는 깊은 두 홈이 남긴 자리인데, 앞의 얕은 홈이 Z-2까지 깎았다: 1 mm 위를 지나는 T2는 처음부터 끝까지 허공이다
    expect(spans(mill(`${HEAD}${slot(30.5, -2, 103)}${slot(24.45, -4, 103)}${slot(36.55, -4, 103)}T2 M6\n${slot(30.5, -1, 110)}M30`, tools))).toEqual(['20번 120 1 옆']);
    // 소재의 끝(Y60)까지 넓히는 홈: 마지막 마디 (100, 60)은 X 94.9에서 깎인다. 거기서 X 106까지 11에서 5를 뺀다
    expect(spans(mill(`${HEAD}${slot(51, -2, 100)}${slot(56.9, -2, 106)}M30`, tools))).toEqual(['11번 6 0 옆']);
  });

  it('시간의 합이 맞고, 되풀이되는 길은 한 묶음이며, 재생하며 나눠 가거나 되감아도 답이 같다', () => {
    const body = `${HEAD}G0 X10. Y10. Z30.\n${[10, 30, 50, 70].map((x) => `G0 X${x}. Y10.\nZ30.\nG1 Z-3. F120.\nX${x + 8}. F600.\nG1 Z30. F3000.`).join('\n')}\nG0 Z50.`;
    const [a, b] = [mill(body), mill(body, FLAT, 0.3)];
    const [t] = a.air.tools;
    // 하나에 33 내려감(16.5초) · 8 깎음(0.8초) · 33 올라감(0.66초). 허공은 25 내려감과 28 올라감
    expect([t!.feed, t!.air, t!.short].map((v) => Math.round(v * 100) / 100)).toEqual([71.84, 52.24, 10.4]);
    expect(a.air.spans.map((l) => [l.length, l[0]!.way])).toEqual([[4, 1], [4, 2]]);
    expect(spans(b)).toEqual(spans(a));
    expect(b.air.tools[0]!.air).toBeCloseTo(t!.air, 6);
  });

  it('inch 프로그램이면 5 mm도 0.2 inch로 본다', () => {
    const { air } = mill(`${HEAD.replace('G21', 'G20')}G0 X2. Y1. Z2.\nG1 Z-.1 F10.\nX3. F20.\nG0 Z2.`, { 1: tool('flat', 0.5) }, 0, 1 / 25.4);
    expect(air.spans.flat().map((s) => [s.len.toFixed(2), s.gap!.toFixed(2)])).toEqual([['1.80', '0.20']]);
  });

  it('다른 면이 비운 데를 지나는 것도 허공이다', () => {
    // 위에서 폭 16(Y12 ~ 28)의 홈을 내고, 옆(Y0)에서 온 폭을 뚫는다: 빈 16 가운데 앞뒤 5를 뺀 6
    const nc = read('G21 G17 G90 G94 G54\nG68.2 X0 Y0 Z0 I0 J0 K0\nG53.1\nT1 M6\nS5000 M3\nG0 X-12 Y20 Z50\nZ-15\nG1 X72 F1000\nG0 Z100\nG69\nG0 A0 B0 C0\nG68.2 X0 Y0 Z0 I0 J90 K0\nG53.1\nT2 M6\nS5000 M3\nG0 X30 Y-8 Z50\nZ2\nG1 Z-40 F1000\nG0 Z100\nG69\nM30');
    const it = wholeMesh({ moves: movesOf(nc), faces: nc.faces!, ids: [...new Set(nc.faces!.face)].filter((k) => k >= 0), box: { min: [0, 0, -30], max: [60, 40, 0] }, cell: 1, tools: [{ number: 1, tool: tool('flat', 16) }, { number: 2, tool: tool('flat', 6) }], defaultTool: tool('flat', 6), load: loadInput(nc), quiet: true } as never);
    let r = it.next();
    while (!r.done) r = it.next();
    const of2 = r.value.load!.air!.spans.flat().filter((s) => s.tool === 2);
    expect(of2.map((s) => [Math.round(s.len), s.gap, s.from.map(Math.round)])).toEqual([[6, 0, [30, 17, -8]]]);
  });
});

describe('선반', () => {
  const NOSE: TurnTool = { kind: 'turn', tip: 4, r: 0.8, size: 0, angle: 118, bar: 0 };
  const lathe = (body: string, tools: Record<number, TurnTool> = { 1: NOSE }): { nc: NcPayload; air: SimAir; jobs: TurnJob[] } => {
    const nc = read(`G21 G99 G97 S1000 M3\n${body}\nM30`, { lathe: true });
    const jobs = turnJobs(nc, (i) => sourceLine(nc.source, i)).at;
    const e = new TurnEngine({ moves: movesOf(nc), speed: cutSpeeds(nc.moves, nc.arcs, nc.timeline), feed: turnFeeds(nc.moves), guess: false, jobs, threads: new Int32Array(), tools: Object.entries(tools).map(([n, t]) => ({ number: Number(n), tool: t })), stock: { outer: 25, inner: 0, back: -100, front: 0 }, comp: null, tol: 0.01 }, false);
    e.advance({ move: nc.moves.count, frac: 0 });
    return { nc, air: e.facts.air!, jobs: e.facts.jobs };
  };

  it('멀리서 다가감 · 띄워서 되돌아옴 · 한 번 더 지남 · 드릴을 높은 데서. 0.01을 다듬는 것은 깎은 것이다', () => {
    const got = (body: string, tools?: Record<number, TurnTool>): string[] => spans(lathe(body, tools));
    expect([
      got('T0101\nG0 X46 Z30\nG1 Z-20 F0.2\nG0 X60'),
      got('T0101\nG0 X46 Z2\nG1 Z-40 F0.2\nX47\nZ2\nG0 X60'),
      got('T0101\nG0 X46 Z2\nG1 Z-40 F0.2\nG0 X50\nZ2\nX46\nG1 Z-40\nG0 X60'),
      got('T0303\nG0 X0 Z40\nG1 Z-20 F0.1\nG0 Z5', { 3: { ...NOSE, kind: 'drill', r: 0, size: 20, tip: 7 } }),
      got('T0101\nG0 X46 Z2\nG1 Z-40 F0.2\nG0 X50\nZ2\nX45.98\nG1 Z-40\nG0 X60'),
    ]).toEqual([['4번 25 5.5 옆'], ['6번 38 0.5 옆'], ['8번 42 0 옆'], ['4번 35 5 옆'], []]);
  });

  it('가공마다의 표에 적는 가장 깊은 절입은 평균이 아니라 0.5 mm 넘게 이어진 데의 것이다', () => {
    // 앞 공구가 Z-20에서 멈춘 턱 5(반지름)를 다음 공구가 1.2 mm만 지난다. 노즈의 지름(1.6 mm) 동안의 평균이면 4쯤이다
    const { jobs } = lathe('T0101\nG0 X40 Z2\nG1 Z-20 F0.2\nG0 X60 Z50\nT0202\nG0 X39.6 Z2\nG1 Z-21.2 F0.1\nG0 X60', { 1: { ...NOSE, r: 0 }, 2: { ...NOSE, r: 0.8 } });
    expect(jobs.map((j) => Math.round(j.depth * 10) / 10)).toEqual([5, 5.2]);
  });
});
