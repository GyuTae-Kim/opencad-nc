/**
 * 636차: 첫 제품을 재고 고칠 보정 — 재어 볼 치수 찾기(src/gauge-mill.ts · src/gauge-turn.ts · src/app/gauge-doc.ts)와 값 정하기(src/gauge.ts). 답은 모두 손셈이다.
 * 보정을 일부러 틀리게 준 길로 다시 깎아 잰 무작위 견줌은 README 636차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { millGauge, turnGauge } from '../src/app/gauge-doc';
import { parseForView } from '../src/app/payload';
import { nearest, readEntries, solveGauge, type GaugeDim, type GaugeSpot } from '../src/gauge';
import { millSpots, type MillSpots } from '../src/gauge-mill';
import { turnSpots } from '../src/gauge-turn';
import { simToolRows, usedTools } from '../src/sim/setup';
import { TurnEngine } from '../src/sim/turn';
import { turnFeeds, turnPoints, turnToolRows, type TurnToolTable } from '../src/sim/turn-setup';
import { turnLoops } from '../src/sim/turn-shape';
import { compPlan, viaOf, widenMoves, type CompAs } from '../src/sim/via';
import { sourceLine } from '../src/text';

const run = <T>(g: Generator<unknown, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const parse = (name: string, text: string, opt: object = {}) => parseForView(name, new TextEncoder().encode(text), opt as never).nc!;
/** 지름 10인 공구로 깎는 글에서 치수를 찾는다. 소재는 100 × 100 × 20(원점은 윗면의 가운데) */
function mill(text: string, name = 'a.nc', opt: object = { dialect: 'fanuc' }, as: CompAs | null = 'outline', sure = true): MillSpots {
  const nc = parse(name, text, opt);
  const rows = simToolRows({ tools: nc.tools, units: nc.units, used: usedTools(nc.moves.tool, nc.moves.count), lineAt: (i) => sourceLine(nc.source, i), lineCount: nc.source.lineCount }, {});
  const plan = nc.compRuns?.length ? compPlan(nc as never, { tool: () => ({ radius: 5, kind: 'flat', sure: true }), machine: () => null, as }) : null;
  const via = plan ? (viaOf(nc as never, plan)?.via ?? null) : null;
  const { arcs, moves: m } = nc;
  const wide = via ? { ...nc, arcs: { center: via.arcCenter, plane: via.arcPlane, sweep: via.arcSweep }, moves: { ...m, ...widenMoves({ ...m, arcCenter: arcs.center, arcPlane: arcs.plane, arcSweep: arcs.sweep }, via) } } : nc;
  return run(millSpots(millGauge({ nc, wide: wide as never, via, plan, rows, stock: { min: [-50, -50, -20], max: [50, 50, 0], sure } }, (i) => `G${54 + i}`)));
}
const say = (s: GaugeSpot): string => [`${s.kind} ${Number(s.value.toFixed(3))}`, s.faces.map((f) => (f.tool < 0 ? '소재' : `T${f.tool}:${f.line + 1}`)).join(' '), ...s.terms.map((t) => `${t.k > 0 ? '+' : ''}${t.k}·${t.reg}`), ...(s.why ? [s.why] : [])].join(' | ');
const find = (g: { find(n: number, w: number): GaugeSpot[] }, v: number, k = 1): string[] => nearest(g.find(v, 0.05), v, 0.05, k).map(say);

const HEAD = '%\nO1\n(T1 D=10. CR=0. - FLAT END MILL)\n(T2 D=10. CR=0. - FLAT END MILL)\nG21 G90 G17 G54 G40\n';
const go = (t: number, h = `G43 H${t} `): string => `T${t} M6\nS3000 M3\nG0 X0. Y0.\n${h}Z50.\nZ2.\nG1 Z-5. F200\n`;
/** 40 × 30 포켓을 왼쪽 보정으로(반시계) */
const pocket = (d: string): string => `G41 ${d} X10. Y-15.\nX20.\nY15.\nX-20.\nY-15.\nX12.\nG40 X0. Y0.\nG0 Z50.\n`;

describe('밀링에서 잴 수 있는 치수', () => {
  it('포켓은 D를 늘리면 두 배로 좁아지고, 깊이는 H를 늘리면 얕아진다. 황삭의 벽은 고르지 않는다', () => {
    const rough = go(2) + 'X-14.8 F200\nX14.8\nY9.8\nX-14.8\nY-9.8\nX14.8\nY0.\nG0 Z50.\n';
    const g = mill(`${HEAD}${rough}${go(1)}${pocket('D11')}M30\n%\n`);
    // 바닥은 가운데를 황삭이, 벽 둘레를 다듬기가 마지막으로 깎았다: 둘 다 보인다
    expect([find(g, 40), find(g, 30), find(g, 5, 2)]).toEqual([['slot 40 | T1:30 T1:28 | -2·D11'], ['slot 30 | T1:31 T1:29 | -2·D11'], ['depth 5 | 소재 T2:12 | -1·H2', 'depth 5 | 소재 T1:32 | -1·H1']]);
    // 3D에서 고른 줄이 깎은 것만
    expect(g.find(null, 0, 29).map(say).filter((t) => t.startsWith('slot'))).toEqual(['slot 40 | T1:30 T1:28 | -2·D11']);
  });

  it('섬은 거꾸로 넓어진다. 뒤에서 같은 윤곽을 다시 지난 공구의 것이다. 구멍 둘레를 도는 원은 지름으로', () => {
    const island = (t: number): string => `T${t} M6\nS3000 M3\nG0 X0. Y-40.\nG43 H${t} Z50.\nZ2.\nG1 Z-5. F200\nG42 D${t} X20. Y-20.\nY20.\nX-20.\nY-20.\nX20.\nG40 X0. Y-40.\nG0 Z50.\n`;
    expect(find(mill(`${HEAD}${island(1)}${island(2)}M30\n%\n`), 40)).toEqual(['land 40 | T2:28 T2:26 | +2·D2']);
    expect(find(mill(`${HEAD}${go(1)}G41 D1 X10. Y-15.\nG3 X25. Y0. R15.\nX25. Y0. I-25.\nX10. Y15. R15.\nG1 G40 X0. Y0.\nG0 Z50.\nM30\n%\n`), 50)).toEqual(['bore 50 | T1:14 | -2·D1']);
  });

  it('두 공구가 나눠 깎은 폭에는 두 보정이 든다', () => {
    const half = (t: number, x: number): string => `${go(t)}X${x}. Y-20.\nY20.\nG0 Z50.\n`;
    const text = `${HEAD}${half(1, -10)}${half(2, 10)}T1 M6\nG0 X0. Y0.\nG43 H1 Z5.\nG1 Z-5. F200\nY20.\nY-20.\nG0 Z50.\nM30\n%\n`;
    // 중심의 길은 D로 바뀌지 않는다
    expect(find(mill(text), 30)).toEqual(['slot 30 | T1:13 T2:22 | centre']);
    const both = `${HEAD}${go(1)}G41 D1 X-15. Y20.\nY-20.\nG40 X0. Y0.\nG0 Z50.\n${go(2)}G41 D2 X15. Y-20.\nY20.\nG40 X0. Y0.\nG0 Z50.\nM30\n%\n`;
    expect(find(mill(both), 30)).toEqual(['slot 30 | T1:13 T2:23 | -1·D1 | -1·D2']);
  });

  it('보정이 없는 까닭과 컨트롤러마다의 칸 이름', () => {
    const flat = (h: string): string => `${HEAD}${go(1, h)}X20.\nG0 Z50.\nM30\n%\n`;
    expect([find(mill(flat('')), 5), find(mill(flat('G44 H1 ')), 5), find(mill(flat('G43 '), 'a.nc', { dialect: 'linuxcnc' }), 5), mill(flat('G43 H1 '), 'a.nc', undefined, null, false).find(5, 0.05)]).toEqual([['depth 5 | 소재 T1:12 | nolen'], ['depth 5 | 소재 T1:12 | g44'], ['depth 5 | 소재 T1:12 | -1·T1 Z'], []]);
    const sie = 'G71 G90 G17 G54 G40\n; T1 D=10. CR=0. - FLAT END MILL\nT1 D2 M6\nS3000 M3 F200\nG0 X0 Y0 Z50\nPOCKET4(50,0,2,-5,15,0,0,5,0,0,200,100,0,11,8)\nG0 Z100\nM30\n';
    const s = mill(sie, 'a.mpf', { dialect: 'siemens' });
    expect([find(s, 30), find(s, 5)]).toEqual([['bore 30 | T1:6 | -2·T1 D2 R'], ['depth 5 | 소재 T1:6 | -1·T1 D2 L1']]);
    const hei = '0 BEGIN PGM A MM\n1 TOOL DEF 1 L+0 R+5\n2 TOOL CALL 1 Z S3000\n3 L Z+50 R0 FMAX M3\n4 L X+0 Y+0 R0 FMAX\n5 L Z-5 F200\n6 L X+20 Y+0 RL\n7 L Y+15\n8 L X-20\n9 L Y-15\n10 L X+20\n11 L Y+2\n12 L X+0 Y+0 R0\n13 L Z+50 R0 FMAX M30\n14 END PGM A MM\n';
    expect(find(mill(hei, 'a.h', {}, null), 40)).toEqual(['slot 40 | T1:10 T1:12 | -2·T1 DR']);
    const holes = mill(`${HEAD.replace('FLAT END MILL', 'DRILL')}T1 M6\nS900 M3\nG0 X0. Y0.\nG43 H1 Z50.\nG98 G81 X-40. Y0. Z-8. R2. F100.\nX3.\nG80\nM30\n%\n`);
    expect([find(holes, 8), find(holes, 10, 2), find(holes, 43)]).toEqual([['depth 8 | 소재 T1:11 | -1·H1'], ['drill 10 | T1:10 | drill', 'edge 10 | 소재 T1:10 | pitch'], ['pitch 43 | T1:10 T1:11 | pitch']]);
  });
});

describe('선반에서 잴 수 있는 치수', () => {
  it('바깥지름도 안지름도 X를 늘리면 커진다. 같은 공구가 깎은 두 면의 사이는 변하지 않는다', () => {
    const text = '%\nO1\nG21 G40 G18 G99\nT0101 (OD)\nG97 S800 M3\nG0 X44. Z0.\nG1 X0. F0.2\nG0 X40. Z2.\nG1 Z-30. F0.1\nX44.\nG0 X100. Z100.\nT0212 (BORING BAR)\nG0 X20. Z2.\nG1 Z-10. F0.1\nX0.\nG0 Z100.\nT0303 (GROOVE 3MM)\nG0 X44. Z-20.\nG1 X34. F0.05\nX44.\nG0 X100. Z100.\nM30\n%\n';
    const nc = parse('a.nc', text, { dialect: 'fanuc', lathe: true });
    const user: TurnToolTable = { 1: { kind: 'turn', tip: 4, r: 0.4 }, 2: { kind: 'turn', tip: 1, r: 0 }, 3: { kind: 'groove', tip: 4, r: 0, size: 3 } };
    const rows = turnToolRows(nc, (i) => sourceLine(nc.source, i), nc.source.lineCount, user);
    const { moves: m, arcs } = nc;
    const engine = new TurnEngine({ moves: { ...m, points: turnPoints(nc, rows), arcCenter: arcs.center, arcPlane: arcs.plane, arcSweep: arcs.sweep }, speed: new Float32Array(m.count).fill(100), feed: turnFeeds(m), jobs: Int32Array.of(0), threads: new Int32Array(0), tools: rows.map((r) => ({ number: r.number, tool: r.tool })), stock: { outer: 22, inner: 0, front: 1, back: -50 }, guess: false, comp: null, tol: 0.01 } as never, false);
    while (!engine.advance({ move: m.count, frac: 0 }));
    const g = run(turnSpots(turnGauge(nc, turnLoops(engine.solid, 0.0005), rows, true)));
    expect([find(g, 40), find(g, 20), find(g, 34)]).toEqual([['od 40 | T1:9 | +1·T0101 X'], ['id 20 | T2:14 | +1·T0212 X'], ['od 34 | T3:19 | +1·T0303 X']]);
    expect([find(g, 10), find(g, 3), find(g, 30, 2)]).toEqual([['length 10 | T2:15 T1:7 | +1·T0101 Z | -1·T0212 Z'].map((t) => t.split(' | ').slice(0, 2).concat(['-1·T0212 Z', '+1·T0101 Z']).join(' | ')), ['length 3 | T3:19 T3:19 | same'], ['length 30 | 소재 T3:19 | +1·T0303 Z', 'length 30 | T1:10 T1:7 | same']]);
  });
});

describe('고칠 값', () => {
  const dim = (k: number, nominal: number, got: number, up = 0.02, low = -0.02, reg = 'D1'): GaugeDim => ({ nominal, up, low, got, terms: [{ reg, k }], org: null });
  const ans = (l: GaugeDim[]): (string | number | null)[][] => solveGauge(l).regs.map((r) => [r.reg, r.state, r.value === null ? null : Number(r.value.toFixed(5))]);

  it('부호와 두 배: 안쪽은 줄이고 바깥쪽은 늘린다. 한쪽 공차면 공차의 가운데로', () => {
    expect([ans([dim(-2, 50, 49.97)]), ans([dim(2, 50, 49.97)]), ans([dim(-1, 5, 4.96, 0.05, -0.05, 'H1')]), ans([dim(1, 40, 40.04, 0, -0.02, 'X')])].flat()).toEqual([['D1', 'set', -0.015], ['D1', 'set', 0.015], ['H1', 'set', -0.04], ['X', 'set', -0.05]]);
    // 좁은 공차에 더 가깝게: 0.01과 0.04를 바라는 둘(공차의 반 0.01 · 0.03)에서 같은 몫씩 치우친다
    expect(ans([dim(-1, 50, 49.99, 0.01, -0.01), dim(-1, 30, 29.96, 0.03, -0.03)])).toEqual([['D1', 'set', -0.0175]]);
  });

  it('서로 다른 말을 하면 값을 지어내지 않는다', () => {
    const split = solveGauge([dim(-2, 50, 49.95), dim(-2, 30, 30.03)]);
    expect([split.regs[0]!.state, split.regs[0]!.value, split.regs[0]!.range, split.after]).toEqual(['split', null, null, [null, null]]);
    expect(ans([dim(-2, 50, 49.99), dim(-2, 30, 30.01)])).toEqual([['D1', 'keep', 0]]);
    // 하나만 공차 밖이면 모두 드는 범위를 말한다: 49.97은 −0.025 ~ −0.005, 30.01은 −0.005 ~ 0.015
    expect(solveGauge([dim(-2, 50, 49.97), dim(-2, 30, 30.01)]).regs[0]).toMatchObject({ state: 'split', value: null, range: [expect.closeTo(-0.005, 9), expect.closeTo(-0.005, 9)] });
    expect(ans([dim(-2, 50, 49.9, 0.01, -0.01), dim(-2, 30, 29.98, 0.01, -0.01)])).toEqual([['D1', 'apart', null]]);
  });

  it('둘이 함께 만든 치수는 하나를 알 때만 정한다', () => {
    const both: GaugeDim = { nominal: 30, up: 0.02, low: -0.02, got: 29.95, terms: [{ reg: 'D1', k: -1 }, { reg: 'D2', k: -1 }], org: null };
    expect(solveGauge([both]).regs.map((r) => [r.reg, r.state, Number(r.alone!.toFixed(5))])).toEqual([['D1', 'under', -0.05], ['D2', 'under', -0.05]]);
    const r = solveGauge([both, dim(-2, 50, 49.98)]);
    expect([r.regs.map((x) => [x.reg, Number(x.value!.toFixed(5))]), r.after.map((v) => Number(v!.toFixed(5)))]).toEqual([[['D1', -0.01], ['D2', -0.04]], [30, 50]]);
  });

  it('깎지 않은 면에서 잰 둘이 함께 밀렸을 때만 원점을 말한다. 넣는 자리로 맞춘 값의 예상을 낸다', () => {
    const hole = (nominal: number, got: number): GaugeDim => ({ nominal, up: 0.02, low: -0.02, got, terms: [], org: { reg: 'G54 X', k: 1 } });
    expect([solveGauge([hole(10, 10.05), hole(50, 50.05)]).together.map((t) => [t.reg, Number(t.value.toFixed(5))]), solveGauge([hole(10, 10.05)]).together, solveGauge([hole(10, 10.05), hole(50, 49.95)]).together]).toEqual([[['G54 X', -0.05]], [], []]);
    const r = solveGauge([dim(-2, 50, 49.9707)], (_, v) => Math.round(v * 1000) / 1000);
    expect([r.regs[0]!.value, Number(r.after[0]!.toFixed(5))]).toEqual([-0.015, 50.0007]);
  });

  it('붙여 넣은 표: 탭 · 세미콜론 · 쉼표, 머리줄, 쉼표 소수, 이름 없는 표', () => {
    expect(readEntries('이름\t도면\t위\t아래\t잰 값\nA\t50\t0.02\t-0.01\t50.013\n')).toEqual({ rows: [{ name: 'A', nominal: 50, up: 0.02, low: -0.01, got: 50.013 }], bad: [] });
    expect(readEntries('B;Ø30,5;0,02;;30,49').rows).toEqual([{ name: 'B', nominal: 30.5, up: 0.02, low: -0.02, got: 30.49 }]);
    expect(readEntries('12, 0.05, -0.05, 12.02\n엉터리 5')).toMatchObject({ rows: [{ name: '', nominal: 12, got: 12.02 }], bad: [1] });
  });
});
