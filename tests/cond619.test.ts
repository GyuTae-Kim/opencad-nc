/**
 * 619차: 절삭 조건(src/sim/cond.ts · load.ts · turn.ts) — 답은 모두 표에서 손으로 셈한 것이다.
 * 무작위 프로그램(공구의 꼴 · 이송 방식 · 인치 · 선반)과 견준 것은 README 619차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { cutBads, pitchOf, teethOf, type CutLimit, type CutRow } from '../src/sim/cond';
import { SimEngine, type SimMoves } from '../src/sim/engine';
import { HeightGrid, gridFor } from '../src/sim/grid';
import { CutLoad, cutSpeeds, cutStages } from '../src/sim/load';
import { prepareTool, type SimTool } from '../src/sim/tool';
import { TurnEngine } from '../src/sim/turn';
import { turnComp, turnFeeds, turnJobs, turnSpins, turnToolRows, type TurnToolTable } from '../src/sim/turn-setup';
import { sourceLine } from '../src/text';

const tool = (kind: SimTool['kind'], diameter: number, corner = 0, angle = 118): SimTool => ({ kind, diameter, corner: kind === 'ball' ? diameter / 2 : corner, angle });
const read = (text: string, o: object) => parseForView('a.nc', new TextEncoder().encode(text), o as never).nc!;

/** 소재 60 × 40 × 20(인치면 그 크기의 mm), 긴 변 200칸 */
function mill(text: string, tools: Record<number, SimTool>, fine = 200) {
  const nc = read(text, { dialect: 'fanuc' });
  const m = nc.moves;
  const u = nc.units === 'inch' ? 1 / 25.4 : 1;
  const grid = new HeightGrid(gridFor({ min: [0, 0, -20 * u], max: [60 * u, 40 * u, 0] }, fine));
  const moves: SimMoves = { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep };
  const T = new Map(Object.entries(tools).map(([k, t]) => [Number(k), prepareTool({ ...t, diameter: t.diameter * u, corner: t.corner * u })]));
  const engine = new SimEngine(moves, grid, (n) => T.get(n) ?? T.get(1)!, { checkpointWork: 1e9 });
  engine.load = new CutLoad(moves, grid, (n) => T.get(n) ?? T.get(1)!, { speed: cutSpeeds(m, nc.arcs, nc.timeline), marks: Float64Array.of(0, m.count), stages: cutStages(m, nc.breaks?.at), mm: u, spindle: m.spindle.slice() });
  const { load } = engine;
  engine.advance({ move: m.count, frac: 0 });
  const r = load.result();
  const row = (tool: number, down = false): CutRow | undefined => {
    const t = r.tools.find((x) => x.tool === tool);
    const s = down ? t?.down : t?.side;
    return (s?.kinds?.[0] ?? s)?.cut;
  };
  return { nc, r, row, line: (move: number) => m.line[move]! + 1 };
}
function turn(text: string, user: TurnToolTable) {
  const nc = read(text, { dialect: 'fanuc', lathe: true });
  const m = nc.moves;
  const line = (i: number): string => sourceLine(nc.source, i);
  const rows = turnToolRows(nc, line, nc.source.lineCount, user);
  const e = new TurnEngine(
    { moves: { ...m, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep }, speed: cutSpeeds(m, nc.arcs, nc.timeline), feed: turnFeeds(m), spins: turnSpins(nc), guess: false, jobs: turnJobs(nc, line).at, threads: new Int32Array(), tools: rows, stock: { outer: 25, inner: 0, back: -60, front: 0 }, comp: turnComp(nc, rows, 0.0005), tol: 0.01 },
    false,
  );
  e.advance({ move: m.count, frac: 0 });
  return e.facts.jobs.map((j) => j.cut!);
}
const H = 'G21 G90 G17 G54 G94\nT1 M6\nS1000 M3\n';
const slot = (z: number, y = 20): string => `G0 X-10 Y${y} Z5\nG1 Z${z} F600\nX70\nG0 Z5\n`;
const speed = (dia: number, spin: number): number => (Math.PI * dia * spin) / 1000;
/** 어긋난 것만 「이름 값 (답)」으로 */
const off = (name: string, got: number | null | undefined, want: number, tol: number): string[] => (got !== null && got !== undefined && Math.abs(got - want) <= tol * Math.abs(want) ? [] : [`${name} ${got} (${want})`]);

describe('절삭 조건의 손셈', () => {
  it('속도는 날이 살에 닿은 지름으로, 칩은 좁게 물린 만큼 얇게. 절입 0.5의 볼 10은 지름 4.36이다', () => {
    const bad: string[] = [];
    const ball = 2 * Math.sqrt(0.5 * 9.5);
    for (const [name, row, dia, ap, ae, thin] of [
      ['홈', mill(H + slot(-3), { 1: tool('flat', 10) }).row(1), 10, 3, 10, 1],
      ['어깨에 폭 2', mill(H + slot(-5, -3), { 1: tool('flat', 10) }).row(1), 10, 5, 2, 0.8],
      ['볼을 얕게', mill(H + slot(-0.5), { 1: tool('ball', 10) }, 400).row(1), ball, 0.5, 0, ball / 10],
      ['모따기 90도', mill(H + slot(-2), { 1: tool('drill', 12, 0, 90) }).row(1), 4, 2, 0, Math.SQRT1_2],
    ] as [string, CutRow, number, number, number, number][])
      bad.push(...[...off('속도', row.vc?.usual, speed(dia, 1000), 0.03), ...off('절입', row.ap?.usual, ap, 0.08), ...(ae ? off('폭', row.ae?.usual, ae, 0.08) : []), ...off('칩', row.thin?.usual, thin, 0.05), ...off('회전당', row.conds[0]!.rev, 0.6, 1e-6)].map((t) => `${name}: ${t}`));
    expect(bad).toEqual([]);
  });

  it('안쪽 원호의 벽에서 날 끝이 빠른 몫 = (중심의 반지름 + 날의 반지름) ÷ 중심의 반지름. 살이 안쪽에만 있거나 벽으로 다가가는 원호는 아니다(620차)', () => {
    const F10 = { 1: tool('flat', 10) };
    const round = (r: number, z: number, feed: number): string => `G0 X${30 + r} Y20 Z2\nG1 Z${z} F300\nG3 X${30 + r} Y20 I-${r} J0 F${feed}\nG0 Z5\n`;
    const brims = (text: string, tools: Record<number, SimTool> = F10): string => {
      const g = mill(text, tools);
      return g.row(1)!.conds.flatMap((c) => (c.brim ? [`${c.feed}: ${c.brim.times.toFixed(2)}@${g.line(c.brim.at)}`] : [])).sort().join(' ');
    };
    const bad = [
      ['속을 파고 넓힘', brims(H + round(1, -2, 600) + round(3, -2, 500)), '500: 2.67@10 600: 6.00@6'],
      ['기둥 바깥의 다듬기', brims(H + `G0 X47 Y20 Z2\nG1 Z-2 F300\nG2 X47 Y20 I-17 J0 F600\nG0 Z5\nX45\nG1 Z-2 F300\nG2 X45 Y20 I-15 J0 F500\nG0 Z5\n`), '600: 1.29@6'],
      ['주머니의 귀', brims(H + 'G0 X20 Y15 Z2\nG1 Z-2 F600\nX40\nY25\nX20\nY15\nX19 Y14 F400\nX40\nG3 X41 Y15 I0 J1\nG1 Y25\nG0 Z5'), '400: 6.00@12'],
      ['벽으로 다가감', brims(H + 'G0 X30 Y-20 Z2\nG1 Z-2 F600\nY-8\nG3 X33 Y-5 I0 J3\nG1 X70\nG0 Z5'), ''],
      ['세로로 선 원호', brims(H + 'G0 X20 Y20 Z2\nG1 Z-2 F300\nG18 G2 X30 Z-2 I5 K0 F600\nG17 G0 Z5'), ''],
      ['큰 원호', brims(H + 'G0 X55 Y20 Z2\nG1 Z-2 F300\nG3 X55 Y20 I-60 J0 F600\nG0 Z5'), ''],
    ].flatMap(([name, got, want]) => (got === want ? [] : [`${name}: ${got}`]));
    expect(bad).toEqual([]);
  });

  it('기운 면을 얕게 훑는 볼은 볼의 옆이 닿아 지름이 크다(절입으로 셈하면 절반)', () => {
    // 26.6도의 비탈(평 엔드밀의 계단) 위를 0.3 파고들며 지난다
    const lean = Math.atan(0.5);
    const steps = Array.from({ length: 25 }, (_, k) => `G0 X-15 Y${k - 1} Z5\nG1 Z${-13 + k * 0.5} F2000\nX75`).join('\nG0 Z5\n');
    const ball = [10, 11, 12].map((y) => `G0 X-10 Y${(y - 5 * Math.sin(lean)).toFixed(3)} Z5\nG1 Z${(-15 + y * 0.5 - 0.3 + 5 * Math.cos(lean) - 5).toFixed(3)} F900\nX70`).join('\nG0 Z5\n');
    const row = mill(`${H}T2 M6\nS1000 M3\n${steps}\nG0 Z5\nT1 M6\nS1000 M3\n${ball}\nG0 Z5`, { 1: tool('ball', 10), 2: tool('flat', 10) }).row(1)!;
    expect(row.ap!.usual).toBeLessThan(1);
    // 닿은 데의 가운데가 이미 10 × sin 26.6° = 4.5, 파고든 끝은 7 안팎
    expect([row.dia!.usual > 6, row.dia!.usual < 9]).toEqual([true, true]);
  });

  it('공구의 1/4보다 짧은 한 줄의 이송도 드러나고, 비운 데를 빠르게 옮겨 간 것은 깎는 이송이 아니다', () => {
    const g = mill(`${H}G0 X-10 Y20 Z5\nG1 Z-3 F600\nX30\nX31.5 F6000\nX70 F600\nX-10 F5000\nG0 Z5`, { 1: tool('flat', 10) });
    expect(g.row(1)!.conds.map((c) => [c.spin, Math.round(c.feed), g.line(c.move)])).toEqual([[1000, 600, 6], [1000, 6000, 7]]);
    // 칸(0.3)보다 얇게 다듬기만 하는 공구도 조건은 적는다
    const thin = mill(`${H}${slot(-10, 0)}T2 M6\nS3000 M3\nG0 X-10 Y0.1 Z5\nG1 Z-10 F900\nX70\nG0 Z5`, { 1: tool('flat', 10), 2: tool('flat', 10) });
    expect(thin.r.faint!.map((f) => [f.tool, f.cut.conds.map((c) => [c.spin, c.feed, c.faint])])).toEqual([[2, [[3000, 900, true]]]]);
  });

  it('잘게 나눠 적은 길에서도 보통 절입과 폭이 그대로다: 평 끝이 같은 높이를 다시 지나거나, 둥근 날이 한 마디를 여러 번에 낮춰도', () => {
    const cut = (step: number): string => (step ? Array.from({ length: Math.round(84 / step) }, (_, k) => `X${(-12 + (k + 1) * step).toFixed(3)}`).join('\n') : 'X72');
    const path = (step: number, z: number, ys: number[]): string => H + ys.map((y) => `G0 X-12 Y${y} Z5\nG1 Z${z} F600\n${cut(step)}\nG0 Z5`).join('\n');
    /** [절입, 폭]: 길게 적은 것과 0.5씩 나눈 것 */
    const of = (t: SimTool, z: number, ys: number[], fine: number): number[][] => [0, 0.5].map((s) => mill(path(s, z, ys), { 1: t }, fine).row(1)!).map((r) => [r.ap!.usual, r.ae!.usual].map((v) => Number(v.toFixed(2))));
    // -2.1은 32비트로 적으면 조금 올라가, 다시 지난 마디가 또 낮아진 것으로 세어졌다: 폭 2.4가 4.8로 나왔다
    const flat = of(tool('flat', 16), -2.1, [12, 14.4, 16.8, 19.2], 200);
    expect(flat.map(([ap, ae]) => [ap, Math.abs(ae! - 2.4) < 0.1])).toEqual([[2.1, true], [2.1, true]]);
    expect(of(tool('ball', 12), -2.97, [20], 250).map((v) => v[0])).toEqual([2.97, 2.97]);
  });

  it('G95 · G93 · 인치 · 드릴의 회전당 이송', () => {
    const one = (head: string, body: string, t: SimTool, down = false): number[] => {
      const c = mill(`${head}\nT1 M6\n${body}`, { 1: t }).row(1, down)!;
      return [c.conds[0]!.feed, c.conds[0]!.rev, c.vc!.high].map((v) => Number(v.toPrecision(4)));
    };
    expect(one('G21 G90 G17 G54 G95', 'S2000 M3\nG0 X-10 Y20 Z5\nG1 Z-3 F.15\nX70', tool('flat', 10))).toEqual([300, 0.15, 62.83]);
    expect(one('G21 G90 G17 G54 G93', 'S2000 M3\nG0 X-10 Y20 Z5\nG1 Z-3 F10\nX70 F5', tool('flat', 10))).toEqual([400, 0.2, 62.83]);
    expect(one('G20 G90 G17 G54', 'S1000 M3\nG0 X-.5 Y.8 Z.2\nG1 Z-.125 F20.\nX2.8', tool('flat', 12.7))).toEqual([20, 0.02, 130.9]);
    expect(one('G21 G90 G17 G54', 'S800 M3\nG0 X30 Y20 Z5\nG81 Z-15 R2 F160\nG80', tool('drill', 10), true)).toEqual([160, 0.2, 25.13]);
  });

  it('선반: 날 끝의 지름으로. 주속 일정이면 적은 주속이고 최고 회전수에 걸리는 안쪽은 느리다', () => {
    const od = { 1: { kind: 'turn', tip: 4, r: 0.4 } } as TurnToolTable;
    const [g97] = turn('G21 G99 G97 S500 M3\nT0101\nG0 X46 Z2\nG1 Z-30 F0.2\nG0 X60', od);
    expect([g97!.vc!.usual.toFixed(2), g97!.ap!.usual.toFixed(2), g97!.conds[0]!.rev.toFixed(3), g97!.conds.length]).toEqual([speed(46, 500).toFixed(2), '2.00', '0.200', 1]);
    const [face] = turn('G21 G99 G50 S2000\nG96 S200 M3\nT0101\nG0 X54 Z-1\nG1 X4 F0.2\nG0 Z5', od);
    const { css, spin } = face!.conds[0]!;
    expect([spin, css!.speed, css!.cap, face!.vc!.high]).toEqual([0, 200, 2000, 200]);
    expect(off('가운데', css!.low, speed(4, 2000), 0.05)).toEqual([]);
  });

  it('한계: 최대는 어느 조건에서든, 최소는 1할 넘게 깎은 조건만. 0.5%와 옆 절입의 칸 하나는 벗어난 것이 아니다', () => {
    const row = mill(`${H}G0 X-10 Y20 Z5\nG1 Z-3 F600\nX30\nX31.5 F6000\nX70 F600\nG0 Z5`, { 1: tool('flat', 10) }).row(1)!;
    const said = (l: Partial<CutLimit>, o: object = {}): string =>
      cutBads(row, { vc: [null, null], fz: [null, null], ap: null, ae: null, drillVc: [null, null], drillFn: [null, null], turnVc: [null, null], turnFn: [null, null], doc: null, ...l }, { dia: 10, teeth: 4, drill: false, down: false, lathe: false, inch: false, cell: 0.3, ...o })
        .map((b) => `${b.what}${b.side ? '+' : '-'}${Math.round((b.value / b.limit) * 100)}`)
        .join(' ');
    expect([said({ vc: [null, 30] }), said({ vc: [null, 31.3] }), said({ vc: [40, null] }), said({ fz: [null, 0.2] }), said({ fz: [0.2, null] }), said({ fz: [0.2, null] }, { teeth: 0 })]).toEqual(['vc+105 vc+105', '', 'vc-79', 'fz+750', 'fz-75', '']);
    expect([said({ ap: 0.2 }), said({ ap: 0.3 }), said({ ae: 0.5 }).startsWith('ae+'), said({ ae: 1 })]).toEqual(['ap+150', '', true, '']);
    // 드릴의 한계는 드릴에만(최소는 온 지름의 속도로 — 센터 드릴의 끝은 지름이 작다), 선삭의 한계는 선반에만
    expect([said({ drillVc: [40, null], turnVc: [null, 1] }, { down: true, drill: true }), said({ drillVc: [30, null] }, { down: true, drill: true, dia: 20 }), said({ turnVc: [null, 30], vc: [null, 1] }, { lathe: true })]).toEqual(['vc-79', '', 'vc+105 vc+105']);
    // 회전당 이송은 드릴에서만, 곧장 내려가는 느린 이송은 최소로 보지 않는다
    expect([said({ drillFn: [null, 0.1] }), said({ drillFn: [null, 0.1] }, { down: true, drill: true }), said({ fz: [0.2, null] }, { down: true })]).toEqual(['', 'fn+600 fn+6000', '']);
  });

  it('탭: M3 없이 M29로 도는 강성 탭도 S로 셈한다. 이름의 피치와 날 수를 읽는다', () => {
    const taps = (text: string, o: object = { dialect: 'fanuc' }, name = 'a.nc'): number[] | undefined => parseForView(name, new TextEncoder().encode(text), o as never).nc!.taps?.filter((_, i) => i % 3).map((v) => Number(v.toPrecision(5)));
    expect(taps('G21 G90 G94\nT1 M6\nG0 X0 Y0 Z5\nM29 S500\nG84 Z-10 R2 F600\nX10\nG80')).toEqual([500, 1.2, 500, 1.2]);
    expect(taps('G21 G90 G95\nT1 M6\nS500 M3\nG0 X0 Y0 Z5\nG84 Z-10 R2 F1.25\nG80')).toEqual([500, 1.25]);
    expect(taps('BEGIN PGM A MM\nTOOL CALL 1 Z S500\nL X+0 Y+0 Z+50 R0 FMAX M3\nCYCL DEF 207 RIGID TAPPING ~\n Q200=2 ;SET-UP CLEARANCE ~\n Q201=-10 ;DEPTH ~\n Q239=+1.25 ;PITCH ~\n Q203=+0 ;SURFACE ~\n Q204=50 ;2ND CLEARANCE\nL X+10 Y+10 R0 FMAX M99\nEND PGM A MM', {}, 'a.h')).toEqual([500, 1.25]);
    expect(['M8X1.25 TAP', 'M10 TAP', '1/4-20 TAP', '#10-32', 'GEWINDEBOHRER M12*1,75', '1/2-4FL'].map((t) => Number(pitchOf(t).toFixed(4)))).toEqual([1.25, 0, 1.27, 0.7937, 1.75, 0]);
    expect(['6MM 4 FLUTE', 'EM D10 3FL', 'D=6 FL=20', 'TOOL T1 D=6.35 CR=0 FL=19.', '10파이 4날', 'VHM 2 SCHNEIDEN', '4枚刃', '4날 길이 20'].map(teethOf)).toEqual([4, 3, 0, 0, 4, 2, 4, 0]);
  });
});
