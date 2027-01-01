/**
 * 650차: 깎기 탭의 공구에 더한 끝 지름(src/sim/tool.ts — 끝이 잘린 원뿔), 도면의 포켓에 남은 귀를 「남은 살 깎기」로 잇기(src/craft-rest.ts), 거의 접한 귀에서 길을 닫기(src/craft-draw.ts rings). 답은 손셈이다.
 * 끝이 잘린 원뿔의 셈마다 정의에서 바로 낸 답과 견준 것은 README 650차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { makeCraft, type CraftCut, type CraftJob, type CraftPart } from '../src/craft';
import { CRAFT_DIALECTS, writeCraft } from '../src/craft-write';
import { rings } from '../src/craft-draw';
import { restParts, restRims } from '../src/craft-rest';
import { makeRest, type RestAsk } from '../src/rest';
import { arcEdge, lineEdge, type Edge, type Rim } from '../src/rest-curve';
import { diaAt } from '../src/sim/cond';
import { HeightGrid } from '../src/sim/grid';
import { simToolRows, usedTools } from '../src/sim/setup';
import { fileTool, prepareTool, profileAt, resolveTool } from '../src/sim/tool';
import { sourceLine } from '../src/text';

const run = <T>(g: Generator<unknown, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const r3 = (v: number): number => Math.round(v * 1e3) / 1e3 + 0;

describe('공구의 끝 지름', () => {
  it('파일의 FLAT=을 읽고, 사람이 넣은 것이 먼저다. 0을 넣으면 뾰족한 날이고, 지름보다 크지 않다. 드릴과 V 날이 아니면 쓰지 않는다', () => {
    const file = fileTool({ diameter: 10, name: 'CHAMFER MILL TIP=90 FLAT=2' });
    const tip = (user?: object, f = file): (number | string | undefined)[] => ((r) => [r.tool.tip, r.kindFrom])(resolveTool(3, f, user, 'mm'));
    expect([tip(), tip({ tip: 0.5 }), tip({ tip: 0 }), tip({ tip: 99 }), tip({ kind: 'flat' }), tip({}, fileTool({ diameter: 10, name: 'D10 END MILL FLAT=2' }))]).toEqual([[2, 'file'], [0.5, 'user'], [undefined, 'user'], [10, 'user'], [undefined, 'user'], [undefined, 'default']]);
  });
  it('90도 · 끝 2 · 지름 10: 끝에서 1까지는 바닥이고, 1 올라갈 때마다 반지름이 1 는다', () => {
    const t = prepareTool({ kind: 'drill', diameter: 10, corner: 0, angle: 90, tip: 2 });
    expect([[0, 1, 2, 5].map((d) => r3(profileAt(t, d))), [0, 1, 9].map((h) => r3(diaAt(t, h)))]).toEqual([[0, 0, 1, 4], [2, 4, 10]]);
    // 깊이 3으로 곧게 지난 골: 가운데에서 1까지 −3, 2에서 −2, 3.5에서 −0.5, 4.5에는 닿지 않는다
    const g = new HeightGrid({ x0: 0, y0: 0, nx: 41, ny: 41, dx: 0.5, dy: 0.5, top: 0, bottom: -10 } as never);
    g.stampSegment(2, 10, -3, 18, 10, -3, t);
    const at = (y: number): number => r3(g.h[(y / 0.5) * 41 + 20]!);
    expect([10, 11, 12, 13.5, 14.5].map(at)).toEqual([-3, -3, -2, -0.5, 0]);
  });
  it('가공 짓기의 모따기 공구: 공구를 부르는 어느 컨트롤러의 글을 열어도 각과 끝 지름을 안다', () => {
    // GRBL은 공구를 부르지 않아 주석을 이을 번호가 없다
    const calls = CRAFT_DIALECTS.filter((d) => d !== 'grbl');
    const box: [number, number][] = [[20, 20], [60, 20], [60, 50], [20, 50]];
    const loop = box.map((p, k): Edge => lineEdge(...p, ...box[(k + 1) % 4]!));
    const part: CraftPart = { kind: 'edge', tool: { call: '3', h: null, dia: 10, spin: 5000, feed: 500, plunge: 200, cone: { point: 60, tip: 1.5 } }, top: null, floor: 0, down: 0, side: 0, leave: 0, under: 0, way: 'climb', enter: 'plunge', angle: 5, x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, cycle: 'drill', q: 0, draw: { loops: [loop], islands: [], whole: true, tabs: null, stop: true, spots: [], edge: { wide: 1, lift: 0.5, done: { floor: -6, prior: 8 }, avoid: [] } } };
    const job: CraftJob = { stock: { x: 100, y: 80, top: 0, bottom: -10 }, origin: 'corner', safe: 50, gap: 2, clear: 3, parts: [part], mm: 1 };
    const cuts = run(makeCraft(job));
    if (!cuts.ok) throw new Error(JSON.stringify(cuts.whys));
    const tools = calls.map((dialect) => {
      const nc = parseForView(dialect === 'heidenhain' ? 'a.h' : dialect === 'siemens' ? 'a.mpf' : 'a.nc', new TextEncoder().encode(writeCraft(job, cuts.cuts, { dialect, inch: false, wcs: 'G54', cool: false }).text), (dialect === 'heidenhain' ? {} : { dialect, lathe: false }) as never).nc!;
      const [row] = simToolRows({ tools: nc.tools, units: nc.units, used: usedTools(nc.moves.tool, nc.moves.count), lineAt: (i: number) => sourceLine(nc.source, i), lineCount: nc.source.lineCount }, {});
      return [row!.tool.kind, row!.tool.diameter, row!.tool.angle, row!.tool.tip].join(' ');
    });
    expect(tools).toEqual(calls.map(() => 'drill 10 60 1.5'));
  });
});

describe('도면의 포켓에 남은 귀를 이어 깎기', () => {
  /** 40 × 30의 포켓을 지름 10으로: 네 귀에 5(√2 − 1)이 남는다 */
  const pocket = (tabs: boolean): [CraftJob, CraftCut[]] => {
    const at: [number, number][] = [[10, 10], [50, 10], [50, 40], [10, 40]];
    const part: CraftPart = { kind: tabs ? 'outline' : 'cavity', tool: { call: '1', h: null, dia: 10, spin: 3000, feed: 600, plunge: 200 }, top: null, floor: -5, down: 5, side: 5, leave: 0, under: 0, way: 'climb', enter: 'plunge', angle: 5, x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, cycle: 'drill', q: 0, draw: { loops: [at.map((p, k): Edge => lineEdge(...p, ...at[(k + 1) % 4]!))], islands: [], whole: !tabs, tabs: tabs ? { at: [0.1], width: 3, height: 1 } : null, stop: false, spots: [] } };
    const job: CraftJob = { stock: { x: 60, y: 50, top: 0, bottom: -5 }, origin: 'corner', safe: 50, gap: 2, clear: 3, parts: [part], mm: 1 };
    const got = run(makeCraft(job));
    if (!got.ok) throw new Error(JSON.stringify(got.whys));
    return [job, got.cuts];
  };
  it('도면의 선이 윤곽이라 귀의 모양을 묻지 않고, 지름 4로 마저 깎으면 2(√2 − 1)이 남는다', () => {
    const [job, cuts] = pocket(false);
    const made = writeCraft(job, cuts, { dialect: 'fanuc', inch: false, wcs: 'G54', cool: false });
    const nc = parseForView('a.nc', new TextEncoder().encode(made.text), { dialect: 'fanuc', lathe: false } as never).nc!;
    const m = nc.moves;
    const moves = { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep };
    const ask: RestAsk = { written: { ...moves, line: m.line }, path: moves, of: Int32Array.from({ length: m.count }, (_, i) => i), plan: null, tools: [{ number: 1, tool: { kind: 'flat', diameter: 10, corner: 0, angle: 118 }, sure: true }], top: 0, dia: 4, flute: 20, reach: 20, down: 5, side: 1, leave: 0, corner: null, walls: false, least: 0.02, mm: 1 };
    const say = (o: Partial<RestAsk>): unknown[] => ((r) => [r.unknown, r.places.map((p) => [...p.at.map(r3), r3(p.before), r3(p.after), p.why].join(' ')).sort()])(run(makeRest({ ...ask, ...o })));
    const rims = restRims(job, cuts, made);
    expect([restParts(job, cuts), rims.length, say({})[0], say({ rims })]).toEqual([[0], 4, 4, [0, ['10 10 -5 2.071 0.828 ', '10 40 -5 2.071 0.828 ', '50 10 -5 2.071 0.828 ', '50 40 -5 2.071 0.828 ']]]);
  });
  it('붙임살을 둔 둘레는 잇지 않는다: 벽에 붙은 붙임살까지 깎게 된다', () => {
    const [job, cuts] = pocket(true);
    expect([restParts(job, cuts), restRims(job, cuts, writeCraft(job, cuts, { dialect: 'fanuc', inch: false, wcs: 'G54', cool: false }))]).toEqual([[], []]);
  });
});

it('곧은 변과 원호가 0.08도 꺾여 만나는 귀(인치): 만나는 데를 지난 2 µm 꼬리가 앞뒤에 하나씩 붙어도 한 바퀴로 닫는다', () => {
  const arc = arcEdge(0.40667, 0.071862, 0.255995, 0.264656, 0.510805);
  const at: [number, number][] = [[0.080836, -0.062651], [0.684504, 0.024736]];
  const loop = [arc, lineEdge(arc.bx, arc.by, ...at[0]!), lineEdge(...at[0]!, ...at[1]!), lineEdge(...at[1]!, arc.ax, arc.ay)];
  const fine = 0.004 / 25.4;
  const back = [...loop].reverse().map((e): Edge => ({ ...e, ax: e.bx, ay: e.by, bx: e.ax, by: e.ay, a0: e.a0 + e.sweep, sweep: -e.sweep }));
  const got = run(rings(back.map((e): Rim => ({ e, side: -1 })), 0.1969 / 2 - fine / 200, fine));
  const [ring] = got!;
  const ends = [ring!.edges[0]!, ring!.edges.at(-1)!] as const;
  expect([got!.length, ring!.closed, Math.hypot(ends[0].ax - ends[1].bx, ends[0].ay - ends[1].by) < 1e-6]).toEqual([1, true, true]);
});
