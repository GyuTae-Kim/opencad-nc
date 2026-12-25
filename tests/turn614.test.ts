/**
 * 614차: 선반의 깎은 모양(src/sim/turn-solid.ts · turn.ts · turn-setup.ts · turn-shape.ts). 답은 모두 손셈이다.
 * 무작위 축 · 구멍 · 홈 · 나사를 네 컨트롤러의 꼴로 지어 노즈 원을 격자에서 굴린 것과 견준 것은 README 614차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { turnDxf, turnStl } from '../src/app/export-data';
import { parseForView } from '../src/app/payload';
import { cutSpeeds } from '../src/sim/load';
import { TurnEngine, type TurnStock } from '../src/sim/turn';
import { turnComp, turnFeeds, turnJobs, turnStock, turnToolRows, type TurnToolTable } from '../src/sim/turn-setup';
import { turnLoops, turnTriangles } from '../src/sim/turn-shape';
import { sourceLine } from '../src/text';

/** 0.01까지(원호와 노즈의 처짐은 0.001 안) */
const near = (v: number): number => Math.round((v + 1e-4) * 100) / 100 + 0;
const BAR: TurnStock = { outer: 25, inner: 0, back: -100, front: 0 };
function cut(text: string, stock: Partial<TurnStock> | null = {}, user: TurnToolTable = {}, dialect?: string) {
  const nc = parseForView('a.nc', new TextEncoder().encode(text), { lathe: true, ...(dialect ? { dialect } : {}) } as never).nc!;
  const line = (i: number): string => sourceLine(nc.source, i);
  const rows = turnToolRows(nc, line, nc.source.lineCount, user);
  const auto = turnStock(nc, rows);
  const m = nc.moves;
  const jobs = turnJobs(nc, line);
  const inch = nc.units === 'inch';
  const engine = new TurnEngine(
    { moves: { ...m, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep }, speed: cutSpeeds(m, nc.arcs, nc.timeline), feed: turnFeeds(m), guess: !stock, jobs: jobs.at, threads: Int32Array.from(nc.threads ?? []), tools: rows, stock: stock ? { ...BAR, ...stock } : auto!, comp: turnComp(nc, rows, inch ? 0.00002 : 0.0005), tol: inch ? 0.0005 : 0.01 },
    inch,
  );
  engine.advance({ move: m.count, frac: 0 });
  const { facts } = engine;
  /** 축의 z에서 [안, 바깥](살이 없으면 null) */
  const at = (z: number): [number, number] | null => {
    const s = engine.solid.find(z);
    const t = (z - s.z0) / (s.z1 - s.z0);
    const v = (k: number): number => near(s.iv[k]! + (s.iv[k + 1]! - s.iv[k]!) * t);
    return s.iv.length ? [v(0), v(s.iv.length - 2)] : null;
  };
  const hits = (): string[] => facts.hits.map((x) => `${m.line[x.move]! + 1} ${x.what} ${Math.round(x.depth * 100) / 100}`);
  return { nc, rows, auto, jobs, engine, facts, at, hits };
}
const H = 'G21 G99 G97 S1000 M3\n';
const r3 = (v: number): number => Math.round(v * 1e3) / 1e3;
/** 노즈의 중심이 c이고 반지름이 r인 원의 아래쪽(중심에서 옆으로 d) */
const nose = (c: number, r: number, d: number): number => near(c - Math.sqrt(r * r - d * d));

describe('선반의 깎은 모양', () => {
  it('거친 깎기의 층마다 노즈의 둥근 귀가 남고, 앞면의 여유가 노즈의 지름보다 두꺼워도 다 깎인다. 앞면을 거칠게 깎은(G72) 턱에 고리가 남지 않는다', () => {
    const a = cut(`(T0101 CNMG120408 OD)\n${H}T0101\nG0 X52 Z5\nZ0\nG1 X-1.6 F0.2\nG0 Z4\nX52\nG90 X46 Z-30 F0.2\nX42\nX38 Z-20\nG0 X100\nM30`, { front: 2.5 });
    expect([a.at(2), a.at(0.1), a.at(-10), a.at(-19.9), a.at(-20.1), a.at(-31), a.hits()]).toEqual([null, null, [0, 19], [0, nose(19.8, 0.8, 0.7)], [0, 21], [0, 25], []]);
    expect(a.rows[0]!.tool).toMatchObject({ kind: 'turn', tip: 4, r: 0.8 });
    const b = cut(`(T0101 OD)\n${H}T0101\nG0 X52 Z2\nG72 W2 R0.5\nG72 P1 Q2 U0 W0 F0.2\nN1 G0 Z-10\nG1 X20\nN2 Z2\nG0 X100 Z50\nM30`);
    expect([b.at(-0.1), b.at(-9), b.at(-11), b.hits(), b.engine.solid.count()]).toEqual([[0, 10], [0, 10], [0, 25], [], 2]);
  });

  it('보정을 켠 다듬기는 윤곽 그대로(뒤로 파인 데까지), 끄면 테이퍼와 원호에 노즈만큼 남는다', () => {
    const body = 'G1 Z0 F0.1\nG3 X20 Z-10 R10\nG1 Z-20\nG2 X30 Z-25 R5\nG1 X40\nX30 Z-35\nZ-40\nX52\n';
    const on = cut(`(T0101 VNMG160404 OD)\n${H}T0101\nG0 X52 Z9\nG42 G0 X0 Z3\n${body}G40 G0 X60\nM30`);
    expect([on.at(-2), on.at(-5), on.at(-15), on.at(-22), on.at(-30), on.at(-38)]).toEqual([[0, 6], [0, near(Math.sqrt(75))], [0, 10], [0, near(15 - Math.sqrt(21))], [0, 17.5], [0, 15]]);
    const off = cut(`(T0101 VNMG160404 OD)\n${H}T0101\nG0 X52 Z9\nG0 X20 Z2\nG1 Z0 F0.1\nX30 Z-20\nX52\nG0 Z9\nM30`);
    // 기울기 각 a인 테이퍼에서 가상의 날 끝과 노즈의 차이 = r(1 − tan(45° − a/2)) … 여기서는 원이 닿는 데로 바로: 중심 (z + r, x + r)에서 비탈까지
    const slope = Math.atan(0.25);
    expect(off.at(-10)![1]).toBe(near(12.5 + 0.4 + 0.4 * Math.tan(slope) - 0.4 / Math.cos(slope)));
  });

  it('홈 · 절단 · 앞면 홈 · 드릴 · 안지름. 크기를 모르는 홈 공구와 드릴은 깎지 않고, 나사는 깎기 전의 지름으로 둔다', () => {
    const a = cut(`(T0303 GROOVE 3MM)\n(T0505 DRILL D16)\n(T0606 BORING BAR R0.4)\n(T0707 FACE GROOVE W=4)\n(T0404 THREAD)\n${H}T0303\nG0 X52 Z-60\nG1 X30 F0.1\nG0 X100\nZ50\nT0505\nG0 X60 Z5\nX0\nG1 Z-40 F0.1\nG0 Z5\nX60\nT0606\nG0 X15 Z2\nX24\nG1 Z-30\nX15\nG0 Z5\nX60\nT0707\nX30 Z2\nG74 R1\nG74 Z-6 Q2000 F0.1\nG0 X54 Z5\nT0404\nG92 X49 Z-20 F1.5\nX48.4\nG0 X100\nM30`);
    expect([a.at(-58), a.at(-61), a.at(-10), a.at(-29.95), a.at(-32), a.at(-38), a.at(-41), a.hits()]).toEqual([[0, 15], [0, 25], [12, 25], [near(11.6 + Math.sqrt(0.16 - 0.35 * 0.35)), 25], [8, 25], [near(2 * Math.tan((59 * Math.PI) / 180)), 25], [0, 25], []]);
    // 앞면 홈: 반지름 15 ~ 19
    expect(a.engine.solid.find(-3).iv.map(r3)).toEqual([12, 12, 15, 15, 19, 19, 25, 25]);
    expect([a.facts.skips.thread!.count, a.facts.doubt, a.rows.find((r) => r.number === 4)!.thread]).toEqual([2, -1, true]);
    const b = cut(`(T0505 DRILL)\n${H}T0505\nG0 X0 Z5\nG1 Z-40 F0.1\nG0 Z5\nX52\nT0303\nZ-20\nG1 X30\nG0 X52\nT0606 (BORING BAR)\nZ5\nX15\nZ-20\nZ5\nM30`);
    // 이름이 없어도 들어간 길로 곧장 나오면 홈이다. 뚫지 않은 구멍에 들어가는 급속은 확실하지 않다
    expect([b.rows.map((r) => r.tool.kind), b.at(-10), b.facts.skips.size!.count, b.facts.skips.size!.tools, b.nc.moves.line[b.facts.doubt], b.hits()]).toEqual([['drill', 'groove', 'turn'], [7.49, 25], 2, [5, 3], 4, ['15 rapid 7.5']]);
  });

  it('도는 공구는 깎지 않고 센다: 이름으로, C축을 돌려 세운 뒤 X로 들어갔다 나오면 이름이 없어도, 축에서 벗어난 드릴 사이클도', () => {
    const s = cut(`(T0707 LIVE ENDMILL D8)\n(T0101 OD)\n${H}T0101\nG0 X52 Z2\nX46\nG1 Z-40 F0.2\nG0 X60\nT0707\nG0 Z-10\nG1 X30 F0.1\nG0 X60\nT0808\nG0 Z-20 C90\nG1 X30\nG0 X60\nC180\nG1 X30\nG0 X60\nZ5\nT0909\nG0 X20\nG83 Z-15 R-3 F0.1\nG80\nG0 Z50\nM30`);
    expect([s.rows.map((r) => r.tool.kind), s.at(-10), s.at(-20), s.facts.skips.live!.tools, s.facts.doubt, s.hits()]).toEqual([['turn', 'live', 'live', 'turn'], [0, 23], [0, 23], [7, 8, 9], -1, []]);
  });

  it('급속이 소재를 지나는 줄과 깊이, 안지름 바가 반대편 벽에, 절단한 뒤에 남은 절삭. 겉을 스치는 급속은 닿음이 아니다', () => {
    const a = cut(`(T0101 OD)\n${H}T0101\nG0 X50 Z5\nZ-50\nX60\nX44\nX60\nX100 Z40\nX40 Z-10\nX60\nM30`);
    expect(a.hits()).toEqual(['7 rapid 3', '10 rapid 5']);
    const b = cut(`(T0505 DRILL D16)\n(T0606 BORING BAR)\n${H}T0505\nG0 X0 Z5\nG1 Z-40 F0.1\nG0 Z5\nX60\nT0606\nG0 X17 Z2\nG1 Z-30\nX4\nG0 Z5\nM30`, {}, { 6: { bar: 12 } });
    // 날 끝이 반지름 2까지 가면 지름 12인 바는 반대편으로 10, 구멍은 8.5
    expect(b.hits()).toEqual(['12 bar 1.5', '13 bar 1.5']);
    const c = cut(`(T0303 PARTING W=3)\n(T0101 OD)\n${H}T0303\nG0 X52 Z-33\nG1 X-1 F0.1\nG0 X60\nZ5\nT0101\nG0 X46 Z2\nG1 Z-20\nG0 X60\nZ-50\nG1 X40\nG0 X60\nM30`);
    expect([c.hits(), c.nc.moves.line[c.facts.parted!.move]! + 1, c.facts.parted!.z, c.at(-10), c.at(-31), c.at(-34)]).toEqual([['11 late 2'], 6, -33, [0, 25], null, [0, 25]]);
  });

  it('걷어 낸 부피와 남은 부피를 더하면 처음 소재다. 가공마다의 절입과 부피율. 되감은 모양은 거기까지만 깎은 것과 같다', () => {
    const a = cut(`(T0101 OD)\n(T0303 GROOVE 3MM)\n${H}T0101\nG0 X50 Z2\nG90 X46 Z-30 F0.2\nX42\nG0 X52\nT0303\nZ-50\nG1 X40 F0.1\nG0 X52\nM30`);
    expect(a.facts.stock - a.facts.volume).toBeCloseTo(a.engine.solid.volume(), 6);
    const ring = (o: number, i: number): number => Math.PI * (o * o - i * i);
    expect(a.facts.jobs.map((j) => [a.jobs.code[a.jobs.at.findLastIndex((x) => x <= j.move)], j.tool, r3(j.volume), r3(j.depth)])).toEqual([['G90', 1, r3(30 * ring(25, 21)), 2], ['', 3, r3(3 * ring(25, 20)), 3]]);
    // 둘째 층: 반지름 23 → 21, 분당 200
    expect([r3(a.facts.jobs[0]!.peak!), r3(a.facts.jobs[1]!.peak!)]).toEqual([r3(ring(25, 23) * 200), r3(3 * ring(25, 24) * 100)]);
    const full = turnLoops(a.engine.solid, 1e-4).map((l) => [...l.points]);
    a.engine.advance({ move: a.nc.moves.kind.indexOf(1), frac: 0.5 });
    // 첫 층을 반쯤(Z2 → Z-30의 반)
    expect([a.at(-13.9), a.at(-14.1)]).toEqual([[0, 23], [0, 25]]);
    a.engine.advance({ move: a.nc.moves.count, frac: 0 });
    expect(turnLoops(a.engine.solid, 1e-4).map((l) => [...l.points])).toEqual(full);
  });

  it('네 컨트롤러의 꼴에서 같은 모양: 지름 · 반지름, 인치, 음수 X, 왼손 날', () => {
    const profile = (x: number): number[] => [x * 10, x * 15];
    const same = [
      cut(`%\n(T0101 OD R0.8)\n${H}T0101\nG0 X52 Z2\nX20\nG1 Z-10 F0.1\nX30 \nZ-20\nX52\nM30`),
      cut(`%_N_A_MPF\nG18 G90 G71 G95\nDIAMON\nG97 S1000 M3\nT1 D1 ; OD R0.8\nG0 X52 Z2\nX20\nG1 Z-10 F0.1\nX30\nZ-20\nX52\nM30`),
      cut(`(linuxcnc)\nG8 G18 G21 G95 G97 S1000 M3\n(OD R0.8)\nT1 M6 G43\nG0 X26 Z2\nX10\nG1 Z-10 F0.1\nX15\nZ-20\nX26\nM2`, {}, { 1: { r: 0.8 } }, 'linuxcnc'),
      cut(`(T0101 OD R0.8)\n${H}T0101\nG0 X-52 Z2\nX-20\nG1 Z-10 F0.1\nX-30\nZ-20\nX-52\nM30`),
    ];
    for (const s of same) expect([s.at(-5)![1], s.at(-9.9)![1], s.at(-15)![1], s.at(-21)![1], s.hits()]).toEqual([...profile(1).slice(0, 1), nose(10.8, 0.8, 0.7), 15, 25, []]);
    const inch = cut('(T0101 OD R.031)\nG20 G99 G97 S1000 M3\nT0101\nG0 X2.1 Z.1\nG1 X1.5 F.01\nZ-1.\nX2.1\nG0 Z.1\nM30', { outer: 1, back: -3 });
    expect([inch.at(-0.5), inch.at(-1.1)]).toEqual([[0, 0.75], [0, 1]]);
    const left = cut(`(T0101 OD)\n${H}T0101\nG0 X52 Z-40\nG1 X40 F0.2\nZ-10\nX52\nM30`, {}, { 1: { tip: 3, r: 0.8 } });
    expect([left.at(-25)![1], left.at(-41)![1], left.at(-9)![1]]).toEqual([20, nose(20.8, 0.8, 0.2), 25]);
  });

  it('소재의 처음 값은 프로그램에서: 이송이 시작하는 X, 소재 위를 지나는 급속, 앞면을 깎는 Z, 뚫지 않은 안지름(관)', () => {
    const of = (t: string): TurnStock => cut(t, null).auto!;
    expect(of(`(T0101 OD)\n${H}T0101\nG0 X54 Z4\nZ0\nG1 X-1 F0.2\nG0 Z2\nX50\nG1 X48\nZ-40\nX54\nG0 Z2\nM30`)).toEqual({ outer: 27, inner: 0, back: -45, front: 1 });
    expect(of(`(T0101 OD)\n${H}T0101\nG0 X60 Z2\nG1 X48 F0.2\nZ-40\nX52\nG0 Z2\nM30`)).toMatchObject({ outer: 26, front: 0 });
    expect(of(`(T0606 BORING BAR)\n(T0101 OD)\n${H}T0606\nG0 X30 Z2\nX36\nG1 Z-30 F0.1\nX30\nG0 Z5\nT0101\nX60\nG1 X50\nZ-20\nX60\nM30`)).toMatchObject({ outer: 30, inner: 17 });
  });

  it('돌린 그물은 모서리마다 짝이 있는 닫힌 입체이고 부피가 맞다. DXF는 축의 위쪽 반의 닫힌 윤곽', () => {
    const s = cut(`(T0505 DRILL D16)\n(T0303 GROOVE 3MM)\n(T0707 FACE GROOVE W=4)\n${H}T0505\nG0 X0 Z5\nG1 Z-40 F0.1\nG0 Z5\nX52\nT0303\nZ-60\nG1 X30\nG0 X52\nZ5\nT0707\nX30\nG1 Z-6\nG0 Z5\nM30`);
    const loops = turnLoops(s.engine.solid, 1e-4);
    const ring = 24;
    const seen = new Map<string, number>();
    let six = 0;
    turnTriangles(loops, ring, (...p) => {
      const v = [0, 3, 6].map((k) => p.slice(k, k + 3).join());
      for (let k = 0; k < 3; k++) seen.set(`${v[k]}|${v[(k + 1) % 3]}`, (seen.get(`${v[k]}|${v[(k + 1) % 3]}`) ?? 0) + 1);
      six += p[0] * (p[4] * p[8] - p[5] * p[7]) + p[1] * (p[5] * p[6] - p[3] * p[8]) + p[2] * (p[3] * p[7] - p[4] * p[6]);
    });
    const odd = [...seen].filter(([e, n]) => seen.get(e.split('|').reverse().join('|')) !== n);
    const flat = (ring / (2 * Math.PI)) * Math.sin((2 * Math.PI) / ring);
    expect([seen.size > 100, odd, Math.abs(six / 6 / (s.engine.solid.volume() * flat) - 1) < 1e-9]).toEqual([true, [], true]);
    const stl = turnStl(loops, 'mm');
    expect([stl.triangles, new DataView(stl.data).getUint32(80, true), Math.abs(stl.volume / s.engine.solid.volume() - 1) < 2e-3]).toEqual([stl.triangles, stl.triangles, true]);
    const dxf = turnDxf(loops, 'mm').split('\r\n');
    const vertex = dxf.flatMap((l, k) => (l === 'VERTEX' ? [`${Number(dxf[k + 4])},${Number(dxf[k + 6])}`] : []));
    expect([dxf.filter((l) => l === 'POLYLINE').length, dxf.at(-2), dxf[dxf.indexOf('$INSUNITS') + 2]]).toEqual([1, 'EOF', '4']);
    for (const p of ['-100,0', '-40,0', '-60,15', '-57,15', '-57,25', '0,8', '0,15', '-6,15', '-6,19', '0,25']) expect(vertex, p).toContain(p);
  });
});
