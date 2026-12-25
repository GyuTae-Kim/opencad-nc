/**
 * 605차: 공구가 한꺼번에 얼마나 깎는지(src/sim/load.ts) — 손으로 셈한 단면 넓이 × 이송과 견준다.
 * 부피의 합은 소재에서 깎은 모양을 뺀 것과 같고, 재어도 높이 지도는 비트까지 그대로다.
 * 606차: 한 공구가 하는 가공마다 나눠 본 보통 값(src/sim/kinds.ts)도 여기서 본다.
 */
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { ncTimeline } from '../src/model';
import { SimEngine, type SimMoves, type SimPosition } from '../src/sim/engine';
import { HeightGrid, gridFor } from '../src/sim/grid';
import { CutLoad, cutSpeeds, cutStages, SPOT, type LoadSide, type LoadSpot, type SimLoad } from '../src/sim/load';
import { prepareTool, type SimTool } from '../src/sim/tool';

const tool = (kind: SimTool['kind'], diameter: number, corner = 0, angle = 118): SimTool => ({ kind, diameter, corner: kind === 'ball' ? diameter / 2 : corner, angle });
const FLAT = tool('flat', 10);
interface Cut {
  load: SimLoad;
  /** 높이 지도를 적분한 걷어 낸 부피 */
  gone: number;
  h: Float32Array;
  line(move: number): number;
}

/** 소재 100 × 60 × 20, 칸 0.25. off = 재지 않음, stops = 끝까지 가기 전에 들르는 자리 */
function cut(text: string, tools: Record<number, SimTool> = { 1: FLAT }, how: { off?: boolean; stops?: SimPosition[]; cells?: number } = {}): Cut {
  const p = parseGcode(`G21 G17 G90 G54\nS1000 M3\n${text}`, { initialPosition: [0, 0, 50] });
  const m = p.moves;
  const spec = gridFor({ min: [0, 0, -20], max: [100, 60, 0] }, how.cells ?? 400);
  const grid = new HeightGrid(spec);
  const moves: SimMoves = { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: p.arcs.center, arcPlane: p.arcs.plane, arcSweep: p.arcs.sweep };
  const T = new Map(Object.entries(tools).map(([k, t]) => [Number(k), prepareTool(t)]));
  const engine = new SimEngine(moves, grid, (n) => T.get(n) ?? prepareTool(FLAT), { checkpointWork: 2000 });
  const load = new CutLoad(moves, grid, (n) => T.get(n) ?? prepareTool(FLAT), { speed: cutSpeeds(m, p.arcs, ncTimeline(p)), marks: Float64Array.from({ length: 11 }, (_, k) => (m.count * k) / 10), stages: cutStages(m, p.breaks?.at) });
  if (!how.off) engine.load = load;
  for (const s of how.stops ?? []) engine.advance(s);
  engine.advance({ move: m.count, frac: 0 });
  const { nx, ny, dx, dy } = spec;
  let gone = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) gone -= grid.h[j * nx + i]! * (i % (nx - 1) ? 1 : 0.5) * (j % (ny - 1) ? 1 : 0.5) * dx * dy;
  return { load: load.result(), gone, h: grid.h, line: (k) => m.line[k]! };
}
const side = (c: Cut, n = 0): LoadSide => c.load.tools[n]!.side!;
const down = (c: Cut, n = 0): LoadSide => c.load.tools[n]!.down!;
const spots = (c: Cut): LoadSpot[] => c.load.spots.flat();
/** 잰 값이 손셈에서 떨어진 비율 */
const off = (got: number | null | undefined, want: number): number => Math.abs(got! - want) / want;
const slot = (z: number, f = 600): string => `T1 M6\nG0 X-10 Y30 Z5\nG1 Z${z} F${f}\nX110\nG0 Z5`;
/** 같은 직선을 잘게 */
const steps = (from: number, to: number, by: number): string => Array.from({ length: Math.ceil(Math.abs(to - from) / by) }, (_, k) => `X${Math.min(to, from + (k + 1) * by).toFixed(3)}`).join('\n');

describe('부피율과 절입의 손셈', () => {
  it('곧은 홈 · 어깨 · 볼 · 불 노즈 · V 날: 단면 넓이 × 이송', () => {
    const bad: string[] = [];
    for (const [name, c, area, depth] of [
      ['홈 10 × 3', cut(slot(-3)), 30, 3],
      ['가장자리에 4만 물린 어깨 깊이 5', cut('T1 M6\nG0 X-10 Y-1 Z5\nG1 Z-5 F600\nX110\nG0 Z5'), 20, 5],
      ['볼 지름 10 깊이 5(반원)', cut(slot(-5), { 1: tool('ball', 10) }), (Math.PI * 25) / 2, 5],
      ['불 노즈 R2 깊이 3', cut(slot(-3), { 1: tool('bull', 10, 2) }), 30 - 2 * (4 - Math.PI), 3],
      ['V 날 90도 깊이 2', cut(slot(-2), { 1: tool('drill', 12, 0, 90) }), 4, 2],
    ] as const) {
      const s = side(c);
      // 칸 0.25의 홈 폭 어림(10 / 0.25줄에 한 줄까지)
      if (off(s.usual, area * 600) > 0.035 || off(s.peak?.value, area * 600) > 0.035 || off(s.depth?.value, depth) > 0.01) bad.push(`${name}: ${s.usual} ${s.peak?.value} ${s.depth?.value}`);
      if (spots(c).length || off(c.load.volume, c.gone) > 1e-9) bad.push(`${name}: 자리 ${spots(c).length} 합 ${c.load.volume} ${c.gone}`);
    }
    expect(bad).toEqual([]);
  });

  it('잘게 나눠 적은 길과 길게 적은 길의 답이 같다(수평 · 비스듬히 내려감, 평 · 볼)', () => {
    const bad: string[] = [];
    for (const t of [FLAT, tool('ball', 10)]) {
      for (const by of [0.4, 3.7]) {
        const [a, b] = [cut(slot(-3), { 1: t }), cut(`T1 M6\nG0 X-10 Y30 Z5\nG1 Z-3 F600\n${steps(-10, 110, by)}\nG0 Z5`, { 1: t })];
        const ramp = (body: string): Cut => cut(`T1 M6\nG0 X5 Y30 Z5\nG1 Z0 F600\n${body}\nG0 Z5`, { 1: t });
        const n = Math.round(90 / (by < 1 ? 0.5 : 3));
        const [c, d] = [ramp('X95 Z-6'), ramp(Array.from({ length: n }, (_, k) => `X${(5 + (90 * (k + 1)) / n).toFixed(3)} Z${((-6 * (k + 1)) / n).toFixed(4)}`).join('\n'))];
        for (const [x, y, name] of [[a, b, '수평'], [c, d, '비스듬히']] as const) {
          const e = Math.max(off(side(x).usual, side(y).usual!), off(side(x).peak!.value, side(y).peak!.value), off(side(x).depth!.value, side(y).depth!.value));
          if (e > 0.05) bad.push(`${t.kind} ${name} ${by}: ${e.toFixed(3)}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('드릴: 온 바닥 × 이송, 절입은 한 번에 내려간 깊이(쪼기면 한 번 몫), 바닥을 뚫으면 소재 두께까지', () => {
    const T = { 1: tool('drill', 8, 0, 90) };
    const g81 = cut('T1 M6\nG0 X20 Y20 Z5\nG81 X20 Y20 Z-15 R2 F100\nX40\nX60\nG80\nG0 Z5', T);
    const g83 = cut('T1 M6\nG0 X20 Y20 Z5\nG83 X20 Y20 Z-15 R2 Q3 F100\nX40\nG80\nG0 Z5', T);
    expect(g81.load.tools[0]!.side).toBeNull();
    expect(off(down(g81).usual, Math.PI * 16 * 100)).toBeLessThan(0.02);
    expect([down(g81).depth!.value, down(g83).depth!.value].map((v) => Math.round(v * 10) / 10)).toEqual([15, 3]);
    expect(down(cut('T1 M6\nG0 X20 Y20 Z5\nG81 X20 Y20 Z-30 R2 F100\nG80', T)).depth!.value).toBe(20);
    expect(spots(g81)).toEqual([]);
  });

  it('회전당(G95) · 역시간(G93) 이송도 분당과 같고, 뒤의 휴지는 넣지 않는다. 이송을 모르면 부피만', () => {
    const want = side(cut(slot(-3))).usual!;
    const at = (head: string, f: string, tail = ''): number => side(cut(`T1 M6\nG0 X-10 Y30 Z5\nG1 Z-3 F600\n${head} G1 X110 ${f}\n${tail}\nG94 G0 Z5`)).usual!;
    expect([at('G95', 'F0.6'), at('G93', 'F5'), at('G93', 'F5', 'G4 P9'), at('G94', 'F600', 'G4 P9')].map((v) => off(v, want) < 1e-3)).toEqual([true, true, true, true]);
    const none = cut('T1 M6\nG0 X-10 Y30 Z5\nG1 Z-3\nX110\nG0 Z5');
    expect([side(none).usual, side(none).peak, side(none).depth!.value]).toEqual([null, null, 3]);
    expect(none.load.tools[0]!.blind).toBeCloseTo(none.gone, 6);
  });

  it('소수점을 빠뜨려 백 km를 가는 직선은 소재에 닿는 데만 토막을 두고, 수십 m를 도는 나선은 부피만 센다', () => {
    const far = cut('T1 M6\nG0 X-10 Y30 Z5\nG1 Z-3 F600\nX99999999.\nX-99999999.\nG0 Z5');
    expect([off(side(far).usual, side(cut(slot(-3))).usual!) < 0.03, off(side(far).volume, far.gone) < 1e-9, spots(far).length]).toEqual([true, true, 0]);
    const loops = cut('T1 M6\nG0 X60 Y30 Z5\nG1 Z-1 F600\nG3 X60 Y30 Z-2 I-10 J0 P900\nG0 Z5', { 1: tool('flat', 1) }, { cells: 100 });
    expect([loops.load.tools[0]!.blind > 0, off(loops.load.volume, loops.gone) < 1e-9]).toEqual([true, true]);
  });
});

describe('보통보다 뚜렷이 많이 깎는 곳', () => {
  it('얕은 홈의 가운데가 갑자기 깊어지면 그 줄과 자리 · 배수 · 깊이 · 폭을 말한다', () => {
    const c = cut('T1 M6\nG0 X-10 Y30 Z5\nG1 Z-1 F600\nX40\nZ-6\nX60\nZ-1\nX110\nG0 Z5');
    expect(spots(c)).toHaveLength(1);
    const [s] = spots(c);
    expect(c.line(s!.move)).toBe(7);
    expect([off(s!.times, 6) < 0.05, off(s!.depth, 6) < 0.02, off(s!.width, 10) < 0.05, s!.down]).toEqual([true, true, true, false]);
    expect(s!.at[0]).toBeGreaterThan(38);
    expect(s!.at[0]).toBeLessThan(62);
    expect([s!.at[1], s!.at[2]]).toEqual([30, -6]);
  });

  it('지름의 반씩 물리는 주머니는 온 폭으로 들어가는 첫 줄만, 네모난 귀는 말하지 않는다. 첫 줄의 이송을 반으로 줄였으면 없다', () => {
    const zig = (f: number): string => `T1 M6\nG0 X12 Y10 Z5\nG1 Z-3 F150\nX88 F${f}\nF1000\n${[15, 20, 25, 30, 35, 40, 45, 50].map((y, k) => `Y${y}\nX${k % 2 ? 88 : 12}`).join('\n')}\nG0 Z5`;
    const full = cut(zig(1000));
    expect(spots(full).map((s) => [full.line(s.move), off(s.times, 2) < 0.05, off(s.width, 10) < 0.05])).toEqual([[5, true, true]]);
    expect(spots(cut(zig(500)))).toEqual([]);
    // 칸이 커서 값이 문턱을 오르내려도 홈 하나는 한 곳
    expect(spots(cut(zig(1000), { 1: FLAT }, { cells: 200 }))).toHaveLength(1);
  });

  it('칸보다 얇은 정삭은 칸이 들쭉날쭉 걸려도 큰 곳이라 하지 않는다(절입은 벽 높이)', () => {
    const ring = (o: number, z: number, f: number): string => `G0 X50 Y${8 - o}\nG1 Z${z} F200\nX${92 + o} F${f}\nY${52 + o}\nX${8 - o}\nY${8 - o}\nX50\nG0 Z5`;
    const c = cut(`T1 M6\nG0 Z5\n${ring(0.13, -4, 800)}\n${ring(0.13, -8, 800)}\nT2 M6\n${ring(0, -8, 1200)}`, { 1: FLAT, 2: FLAT });
    expect(spots(c)).toEqual([]);
    expect(side(c, 1).depth!.value).toBeCloseTo(8, 5);
  });

  it('비슷한 것이 되풀이되면 한 묶음으로 센다(모두 남는다). 세 번까지는 저마다', () => {
    const row = (y: number, xs: number[], d: number): string => `Y${y}\n${xs.map((x) => `X${x}\nZ-4\nX${x + 14 * d}\nZ-1`).join('\n')}\nX${d > 0 ? 110 : -10}`;
    const ribs = (n: number): Cut => cut(`T1 M6\nG0 X-10 Y10 Z5\nG1 Z-1 F600\n${row(10, [2, 38, 74].slice(0, n), 1)}\n${row(30, [98, 62, 26].slice(0, Math.max(0, n - 3)), -1)}\n${row(50, [20].slice(0, Math.max(0, n - 6)), 1)}\nG0 Z5`);
    const groups = (n: number): number[] => ribs(n).load.spots.filter((g) => !g[0]!.down).map((g) => g.length);
    expect([groups(3), groups(7)]).toEqual([[1, 1, 1], [7]]);
  });

  it('구멍 하나만 이송이 세 배면 그 구멍', () => {
    const c = cut('T1 M6\nG0 X20 Y20 Z5\nG81 X20 Y20 Z-9 R2 F100\nX40\nX60 F300\nX80 F100\nG80\nG0 Z5', { 1: tool('drill', 6) });
    expect(spots(c).map((s) => [c.line(s.move), s.down, s.width, Math.round(s.times * 10) / 10])).toEqual([[6, true, 0, 3]]);
  });
});

describe('가공마다의 보통 값(606차)', () => {
  /** 주머니 [10, 90] × [10, 50]의 한 층: 반씩 물리는 왕복, 벽에 al을 남긴다. left면 오른쪽 가운데를 그만큼 덜 깎는다 */
  const level = (z: number, f: string, left = 0, first = f): string => `G0 X15.5 Y15.5 Z5\nG1 Z${z} F200\nX${84.5} ${first}\n${f}\n${[20.5, 25.5, 30.5, 35.5, 40.5, 44.5].map((y, k) => `Y${y}\nX${k % 2 ? 84.5 - (y > 24 && y < 37 ? left : 0) : 15.5}`).join('\n')}\nG0 Z5`;
  /** 벽 다듬기 한 바퀴 */
  const ring = (z: number, f: string): string => `G0 X50 Y30\nG1 Z${z} F200\nY15 ${f}\nX85\nY45\nX15\nY15\nX50\nY30\nG0 Z5`;
  const run = (...body: string[]): Cut => cut(`T1 M6\nS3000 M3\n${body.join('\n')}`, { 1: FLAT }, { cells: 400 });
  const kinds = (c: Cut): string[] => (side(c).kinds ?? []).map((k) => `${[...new Set(k.feed)].join('~')}${k.thin ? ' 얇게' : ''}`);
  /** 많이 깎는 곳의 X(칸 10마다)와 배수 */
  const where = (c: Cut): string[] => spots(c).filter((s) => !s.down).map((s) => `${c.line(s.move)}줄 ${s.times.toFixed(0)}배`);

  it('황삭과 다듬기의 보통 값을 저마다 내어, 황삭의 보통 값에 묻히던 다듬기의 큰 곳을 찾는다. 이송이 같아도, 회전수만 바뀌어도', () => {
    const bad: string[] = [];
    for (const [name, c, want] of [
      ['이송이 다름', run(level(-2, 'F800', 1), level(-4, 'F800', 1), level(-6, 'F800', 1), ring(-6, 'F1200')), ['800', '1200']],
      ['이송이 같음', run(level(-2, 'F800', 1), level(-4, 'F800', 1), level(-6, 'F800', 1), ring(-6, 'F800')), ['800', '800 얇게']],
      ['회전수만 다름', run(level(-2, 'F800', 1), level(-4, 'F800', 1), level(-6, 'F800', 1), 'S6000', ring(-6, 'F800')), ['800', '800']],
    ] as const) {
      const [a, b] = side(c).kinds ?? [];
      if (kinds(c).join() !== want.join()) bad.push(`${name}: ${kinds(c)}`);
      // 반씩 5 × 2, 다듬기 0.5 × 6
      else if (off(a!.usual, 5 * 2 * 800) > 0.03 || off(b!.usual, 0.5 * 6 * b!.feed[0]) > 0.1 || off(a!.volume + b!.volume, side(c).volume) > 1e-6) bad.push(`${name}: ${a!.usual} ${b!.usual} ${a!.volume} ${b!.volume}`);
      const s = spots(c).find((x) => !x.down && x.usual === b?.usual);
      // 오른쪽 벽 가운데의 1 + 0.5
      if (!s || Math.abs(s.at[0] - 85) > 1 || s.at[1] < 20 || s.at[1] > 40 || s.times < 2.5 || s.rate > SPOT * side(c).usual!) bad.push(`${name}: ${JSON.stringify(s)}`);
    }
    expect(bad).toEqual([]);
  });

  it('다듬는 시간이 더 길어도 멀쩡한 황삭을 많이 깎는 곳이라 하지 않는다(온 폭으로 들어가는 첫 줄만)', () => {
    const c = run(level(-6, 'F800'), ...[-2, -4, -6].map((z) => ring(z, 'F300')));
    expect(kinds(c)).toEqual(['800', '300']);
    expect(where(c)).toEqual(['6줄 2배']);
  });

  it('깊이나 이송이 잠깐 바뀐 것으로는 나누지 않는다: 빠뜨린 층 · 높은 소재 · 깊은 데서 줄인 이송 · 제 이송을 적은 첫 줄 · 줄마다 다른 이송', () => {
    const ribs = [4, 40].map((x) => `X${x}\nZ-5 F300\nX${x + 11}\nZ-1 F600`).join('\n');
    const got = {
      층: run(level(-1, 'F800'), level(-2, 'F800'), level(-6, 'F800'), level(-7, 'F800')),
      소재: run(level(-4, 'F800'), ...[-5, -6, -7].map((z) => level(z, 'F800'))),
      '얇은 외곽의 첫 층': run(...[-4, -5, -6, -7].map((z) => ring(z, 'F800'))),
      '깊은 데': run(...[10, 25, 40, 55].map((y) => `G0 X-8 Y${y} Z5\nG1 Z-1 F600\n${ribs}\nX108\nG0 Z5`)),
      '첫 줄': run(level(-2, 'F800', 0, 'F790'), level(-4, 'F800', 0, 'F790')),
      줄마다: run(level(-2, 'F1000').replace(/^X[\d.]+$/gm, (x, at: number) => `${x} F${900 + (at % 5) * 50}`)),
    };
    expect(Object.fromEntries(Object.entries(got).map(([k, c]) => [k, [kinds(c), spots(c).filter((s) => !s.down).length > 0]]))).toEqual(Object.fromEntries(Object.keys(got).map((k) => [k, [[], true]])));
    expect(where(got.층)[0]).toMatch(/4배$|8배$/);
  });

  it('같은 일을 훨씬 빠르게 한 것은 급속 뒤에 새로 시작해도 말하고, 비슷한 가공의 보통 값에 견주며 까닭이 이송이라고 적는다', () => {
    const said = (c: Cut): string[] => [...new Set(spots(c).filter((s) => !s.down && (s.feed || s.times > 2.5)).map((s) => `${s.times.toFixed(0)}배 ${s.feed?.map((v) => v.toFixed(0)).join(' ← ') ?? ''}`))];
    const all = [-2, -4, -6].map((z) => level(z, 'F800'));
    const typo = (f: number, head = ''): Cut => run(all[0]!, all[1]!, `${head}\n${level(-6, `F${f}`)}`, level(-8, 'F800'));
    const loops = Array.from({ length: 30 }, (_, k) => `G3 X${30 + k} Y30 I-3.5 J0 F2000\nG1 X${31 + k}`).join('\n');
    const got = {
      '세 배': said(typo(2400)).at(-1),
      '열 배': said(typo(8000)).at(-1),
      '회전수를 바꾼 뒤 열 배': said(typo(8000, 'S3600')).at(-1),
      '한 바퀴만 열 배인 다듬기': said(run(...all, ring(-2, 'F1200'), ring(-4, 'F12000'), ring(-6, 'F1200'))).filter((x) => x.includes('←')),
      '멈춘 뒤 층을 빠뜨림': said(run(...all, 'M0', level(-12, 'F800'))).length > 0,
      // 여기부터는 다른 일이거나 느린 쪽이 드문 것
      '빠르고 얇은 다듬기': said(run(...all, ...[-2, -4, -6].map((z) => ring(z, 'F3000')))),
      트로코이드: said(run(...all, `G0 X30 Y30\nG1 Z-10 F200\n${loops}\nG0 Z5`)).filter((x) => x.includes('←')),
      '느린 첫 줄': said(run(...[-2, -4, -6].map((z) => level(z, 'F1000', 0, 'F300')))),
      '회전수와 함께 세 배': said(run(...all, 'S9000', level(-8, 'F2400'))),
    };
    expect(got).toEqual({
      // 층마다 첫 줄은 온 폭이라 두 배가 더 붙는다
      '세 배': '6배 2400 ← 800',
      '열 배': '21배 8000 ← 800',
      '회전수를 바꾼 뒤 열 배': '21배 8000 ← 800',
      '한 바퀴만 열 배인 다듬기': [expect.stringMatching(/^[12]\d배 12000 ← 1200$/)],
      '멈춘 뒤 층을 빠뜨림': true,
      '빠르고 얇은 다듬기': [],
      트로코이드: [],
      '느린 첫 줄': [],
      '회전수와 함께 세 배': [],
    });
  });

  it('구멍도 이송이 다른 묶음이면 나누고(빠른 쪽이 드물면 말한다), 멈춘 뒤에 얕게 깎는 것도 나눈다', () => {
    const holes = (y: number, f: number, n: number): string => `G81 X10 Y${y} Z-12 R2 F${f}\n${Array.from({ length: n - 1 }, (_, k) => `X${22 + k * 12}`).join('\n')}\nG80`;
    const drills = (slow: number, fast: number): Cut => cut(`T1 M6\nG0 X10 Y20 Z5\n${holes(20, 100, slow)}\n${holes(40, 250, fast)}`, { 1: tool('drill', 6) });
    const [c, few] = [drills(5, 8), drills(8, 5)];
    expect([down(c).kinds!.map((k) => k.feed[0]), spots(c), down(few).kinds, spots(few).map((s) => s.feed)]).toEqual([[100, 250], [], undefined, Array(5).fill([250, 100])]);
    const m0 = run(level(-4, 'F800'), 'M0', 'G0 X-8 Y56 Z5\nG1 Z-0.5 F200\nX108 F800\nG0 Z5');
    expect(side(m0).kinds!.map((k) => m0.line(k.move))).toEqual([6, 24]);
  });

  it('칸이 커서 1.8배가 넘는지 모르는 곳은 세어 둔다', () => {
    const body = `${level(-2, 'F800')}\n${level(-4, 'F800')}`;
    const [fine, coarse] = [run(body), cut(`T1 M6\n${body}`, { 1: FLAT }, { cells: 100 })];
    expect([fine.load.unsure, spots(fine).length, coarse.load.unsure, spots(coarse).length]).toEqual([0, 2, 2, 0]);
  });
});

/** 물림 · 층 · 나선 · 볼 · 드릴 · 급속이 살을 지남 · 소재 가장자리를 함께 */
const MIXED = [
  'T1 M6\nG0 X-6 Y4 Z5\nG1 Z-3 F300\nX106 F900\nY10\nX-6\nY16\nX106\nG0 Z5',
  'G0 X30 Y40\nG1 Z0 F300\nG3 X30 Y40 Z-4 I6 J0 F500\nG3 X30 Y40 I6 J0\nG1 X70 Z-7\nG0 Z5',
  'T2 M6\nG0 X50 Y30\nG1 Z-6 F300\nG2 X80 Y30 I15 J0 F800\nG1 X96 Y55 Z-9\nG0 X96 Y20\nG0 Z5',
  'T3 M6\nG81 X15 Y50 Z-25 R2 F120\nY57\nG80\nG0 Z5',
].join('\n');
const TOOLS = { 1: FLAT, 2: tool('ball', 8), 3: tool('drill', 6) };

describe('셈을 바꾸지 않는다', () => {
  it('재어도 높이 지도가 비트까지 같고, 부피의 합이 걷어 낸 부피와 같다(급속이 지난 살까지)', () => {
    const [a, b] = [cut(MIXED, TOOLS), cut(MIXED, TOOLS, { off: true })];
    expect(Buffer.compare(Buffer.from(a.h.buffer), Buffer.from(b.h.buffer))).toBe(0);
    expect(off(a.load.volume, a.gone)).toBeLessThan(1e-9);
    expect(a.load.tools.find((t) => t.tool === 2)!.rapid).toBeGreaterThan(10);
    const sum = a.load.tools.reduce((n, t) => n + (t.side?.volume ?? 0) + (t.down?.volume ?? 0) + t.rapid, 0);
    expect(off(sum, a.gone)).toBeLessThan(1e-9);
  });

  it('평 끝의 수평 이동만 따로 내리는 길: 마디마다 거리로 셈한 높이 · 표시 · 급속 깊이와 같다', () => {
    let seed = 605;
    const r = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const spec = { x0: -1, y0: 2, nx: 83, ny: 46, dx: 0.5, dy: 0.5, top: 0, bottom: -9 };
    const g = new HeightGrid(spec);
    g.softMarks = true;
    g.rapidTol = 0.01;
    const h = new Float32Array(spec.nx * spec.ny);
    const mark = new Uint8Array(h.length);
    const bad: string[] = [];
    for (let k = 0; k < 60; k++) {
      const [R, z, rapid] = [0.6 + r() * 6, -r() * 10.5, r() < 0.3];
      const [ax, ay] = [r() * 50 - 5, r() * 30 - 2];
      const [bx, by] = k % 3 ? [r() * 50 - 5, r() * 30 - 2] : [r() * 50 - 5, ay];
      const got = g.stampSegment(ax, ay, z, bx, by, z, prepareTool(tool('flat', 2 * R)), rapid);
      let [changed, deep] = [0, 0];
      for (let n = 0; n < h.length; n++) {
        const [x, y] = [spec.x0 + (n % spec.nx) * spec.dx, spec.y0 + Math.floor(n / spec.nx) * spec.dy];
        const u = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
        if (Math.hypot(x - ax - u * (bx - ax), y - ay - u * (by - ay)) > R || Math.max(z, spec.bottom) >= h[n]!) continue;
        const low = h[n]! - Math.max(z, spec.bottom);
        if (rapid && low > 0.01) mark[n] = 1;
        if (rapid) deep = Math.max(deep, low);
        h[n] = Math.max(z, spec.bottom);
        changed++;
      }
      if (changed !== got.changed || deep !== got.rapidDepth) bad.push(`${k}: ${got.changed}/${changed} ${got.rapidDepth}/${deep}`);
    }
    expect(bad).toEqual([]);
    expect([Buffer.compare(Buffer.from(g.h.buffer), Buffer.from(h.buffer)), Buffer.compare(Buffer.from(g.mark), Buffer.from(mark))]).toEqual([0, 0]);
    expect(mark.includes(1)).toBe(true);
  });

  it('재생하다 되감고 이동을 나눠 깎아도 같은 답(처음 깎을 때 한 번만 적는다)', () => {
    const base = cut(MIXED, TOOLS);
    const bad: string[] = [];
    for (const stops of [
      [{ move: 3, frac: 0.4 }],
      [{ move: 9, frac: 0.7 }, { move: 2, frac: 0.1 }, { move: 14, frac: 0.5 }],
      [{ move: 17, frac: 0.3 }, { move: 17, frac: 0.8 }, { move: 0, frac: 0 }, { move: 25, frac: 0.6 }, { move: 25, frac: 0.2 }],
    ]) {
      const c = cut(MIXED, TOOLS, { stops });
      if (off(c.load.volume, c.gone) > 1e-9) bad.push(`합 ${c.load.volume} ${c.gone}`);
      c.load.tools.forEach((t, k) => {
        const w = base.load.tools[k]!;
        for (const how of ['side', 'down'] as const) {
          const [x, y] = [t[how], w[how]];
          if (!!x !== !!y || (x && y && (off(x.volume, y.volume) > 1e-9 || off(x.usual, y.usual!) > 0.01 || off(x.peak!.value, y.peak!.value) > 0.01 || x.depth!.value !== y.depth!.value))) bad.push(`T${t.tool} ${how} ${JSON.stringify(stops)}`);
        }
      });
      if (spots(c).map((s) => c.line(s.move)).join() !== spots(base).map((s) => base.line(s.move)).join()) bad.push('자리');
    }
    expect(bad).toEqual([]);
  });
});
