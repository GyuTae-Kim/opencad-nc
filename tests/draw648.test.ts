/**
 * 648차: 도면(DXF)의 윤곽으로 짓기 — 선 읽기(src/dxf.ts), 잇기(src/outline.ts), 윤곽을 따라 깎는 길(src/craft-draw.ts)과 다시 읽어 견주기(src/craft-draw-check.ts). 답은 손셈이다.
 * 무작위로 그린 도면을 따로 짠 작은 기계로 깎아 견준 것은 README 648차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { makeCraft, type CraftCut, type CraftJob, type CraftPart } from '../src/craft';
import { checkCraft, type CraftDoc, type CraftSeen } from '../src/craft-check';
import { partedBy } from '../src/craft-loose';
import { CRAFT_DIALECTS, writeCraft, type CraftDialect, type CraftHead } from '../src/craft-write';
import { deepest, peak, type CraftDraw } from '../src/craft-draw';
import { apart } from '../src/craft-draw-check';
import { readDxf, runsOf, type DxfDrawing } from '../src/dxf';
import { NcWriter } from '../src/nc-write';
import { boxOf, outlinesOf, placed, segEdge, windingOf, type Outlines, type Run, type Seg } from '../src/outline';
import { arcEdge, distanceTo, lineEdge, ringsAt, type Edge, type Rim } from '../src/rest-curve';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const round = (v: number, n = 1e4): number => Math.round(v * n) / n + 0;
/** 짝을 이어 DXF 글로 */
const file = (ents: (string | number)[], blocks: (string | number)[] = [], head: (string | number)[] = [], tables: (string | number)[] = []): string => {
  const sec = (name: string, l: (string | number)[]): (string | number)[] => (l.length ? [0, 'SECTION', 2, name, ...l, 0, 'ENDSEC'] : []);
  return `${[...sec('HEADER', head), ...sec('TABLES', tables), ...sec('BLOCKS', blocks), ...sec('ENTITIES', ents), 0, 'EOF'].join('\r\n')}\r\n`;
};
const read = (text: string): DxfDrawing => {
  const r = run(readDxf(text));
  if (!r.ok) throw new Error(r.fault);
  return r.drawing;
};
const runs = (d: DxfDrawing, tol = 0.001, scale = 1): Run[] => run(runsOf(d, new Set(d.layers.map((l) => l.name)), scale, tol));
const seg = (s: Seg): number[] => [s.ax, s.ay, s.bx, s.by, s.bulge].map((v) => round(v));
const segs = (ents: (string | number)[], blocks?: (string | number)[]): number[][] => runs(read(file(ents, blocks))).flatMap((r) => r.segs.map(seg));
const FLIP = [210, 0, 220, 0, 230, -1];
const T45 = round(Math.tan(Math.PI / 8));

describe('DXF에서 선 읽기', () => {
  it('선과 원호와 폴리선: 원호는 반시계로 돌고, 반 바퀴가 넘으면 나눈다', () => {
    expect(segs([0, 'LINE', 8, 'A', 10, 1, 20, 2, 30, 0, 11, 4, 21, 6, 31, 0])).toEqual([[1, 2, 4, 6, 0]]);
    // 350도에서 80도까지 90도
    expect(segs([0, 'ARC', 8, 'A', 10, 0, 20, 0, 40, 10, 50, 350, 51, 80]).map((s) => s[4])).toEqual([T45]);
    expect(segs([0, 'ARC', 8, 'A', 10, 0, 20, 0, 40, 10, 50, 0, 51, 270])).toEqual([[10, 0, round(-10 * Math.SQRT1_2), round(10 * Math.SQRT1_2), round(Math.tan((135 * Math.PI) / 720))], [round(-10 * Math.SQRT1_2), round(10 * Math.SQRT1_2), 0, -10, round(Math.tan((135 * Math.PI) / 720))]]);
    expect(segs([0, 'CIRCLE', 8, 'A', 10, 5, 20, 0, 40, 2])).toEqual([[7, 0, 3, 0, 1], [3, 0, 7, 0, 1]]);
    const lw = [0, 'LWPOLYLINE', 8, 'A', 90, 3, 70, 1, 10, 0, 20, 0, 42, 1, 10, 4, 20, 0, 10, 4, 20, 3];
    const pl = [0, 'POLYLINE', 8, 'A', 66, 1, 70, 1, 0, 'VERTEX', 8, 'A', 10, 0, 20, 0, 42, 1, 0, 'VERTEX', 8, 'A', 10, 4, 20, 0, 0, 'VERTEX', 8, 'A', 10, 4, 20, 3, 0, 'SEQEND'];
    expect([segs(lw), segs(pl)]).toEqual(Array(2).fill([[0, 0, 4, 0, 1], [4, 0, 4, 3, 0], [4, 3, 0, 0, 0]]));
  });
  it('뒤집힌 평면(밀어낸 방향이 −Z)의 것은 X가 뒤집혀 있고 반대로 돈다. LINE의 점은 도면의 좌표 그대로다', () => {
    expect(segs([0, 'ARC', 8, 'A', 10, 10, 20, 0, 40, 5, ...FLIP, 50, 0, 51, 90])).toEqual([[-15, 0, -10, 5, -T45]]);
    expect(segs([0, 'LWPOLYLINE', 8, 'A', 90, 2, 70, 0, 10, 1, 20, 2, 42, 0.5, 10, 4, 20, 6, ...FLIP])).toEqual([[-1, 2, -4, 6, -0.5]]);
    expect(segs([0, 'LINE', 8, 'A', 10, 1, 20, 2, 11, 4, 21, 6, ...FLIP])).toEqual([[1, 2, 4, 6, 0]]);
  });
  it('블록: 기준점을 빼고 배율 · 돌림 · 옮김의 차례로. 한 축만 뒤집으면 원호가 반대로 돈다. 블록 안의 블록과 늘어놓은 것도', () => {
    const arc = [0, 'BLOCK', 2, 'P', 10, 1, 20, 0, 0, 'ARC', 8, '0', 10, 1, 20, 0, 40, 2, 50, 0, 51, 90, 0, 'ENDBLK'];
    // (3, 0) → 기준점 빼기 (2, 0) → 두 배 (4, 0) → 90도 (0, 4) → 옮김 (10, 4)
    expect(segs([0, 'INSERT', 8, 'A', 2, 'P', 10, 10, 20, 0, 41, 2, 42, 2, 50, 90], arc)).toEqual([[10, 4, 6, 0, T45]]);
    expect(segs([0, 'INSERT', 8, 'A', 2, 'P', 10, 10, 20, 0, 41, -1, 42, 1], arc)).toEqual([[8, 0, 10, 2, -T45]]);
    // 놓는 것이 뒤집힌 평면이면 놓는 점의 X도 뒤집힌다
    expect(segs([0, 'INSERT', 8, 'A', 2, 'P', 10, 10, 20, 0, ...FLIP], arc)).toEqual([[-12, 0, -10, 2, -T45]]);
    const nest = [...arc, 0, 'BLOCK', 2, 'Q', 10, 0, 20, 0, 0, 'INSERT', 8, '0', 2, 'P', 10, 5, 20, 5, 0, 'ENDBLK'];
    expect(segs([0, 'INSERT', 8, 'A', 2, 'Q', 10, 100, 20, 0], nest)).toEqual([[107, 5, 105, 7, T45]]);
    const grid = segs([0, 'INSERT', 8, 'A', 2, 'P', 10, 0, 20, 0, 50, 90, 70, 2, 71, 2, 44, 10, 45, 20], arc);
    expect(grid.map((s) => s.slice(0, 2))).toEqual([[0, 2], [0, 12], [-20, 2], [-20, 12]]);
  });
  it('타원 · 스플라인 · 납작해진 원은 넣은 오차 안의 원호로 바뀐다. 두 끝은 그대로다', () => {
    const far = (l: readonly Run[], at: (t: number) => [number, number]): number => {
      const edges = l.flatMap((r) => r.segs.map(segEdge));
      return Math.max(...Array.from({ length: 400 }, (_, k) => ((p) => edges.reduce((q, e) => Math.min(q, distanceTo(e, ...p)), Infinity))(at(k / 400))));
    };
    const oval = (t: number): [number, number] => [20 * Math.cos(2 * Math.PI * t), 8 * Math.sin(2 * Math.PI * t)];
    const l = runs(read(file([0, 'ELLIPSE', 8, 'A', 10, 0, 20, 0, 11, 20, 21, 0, 40, 0.4, 41, 0, 42, 2 * Math.PI])), 0.01);
    expect([l.length, l[0]!.closed, l[0]!.segs.length < 50, far(l, oval) < 0.01]).toEqual([1, true, true, true]);
    // 블록의 배율이 X 2, Y 0.8이면 반지름 10의 원이 같은 타원이다
    const flat = runs(read(file([0, 'INSERT', 8, 'A', 2, 'C', 10, 0, 20, 0, 41, 2, 42, 0.8], [0, 'BLOCK', 2, 'C', 10, 0, 20, 0, 0, 'CIRCLE', 8, '0', 10, 0, 20, 0, 40, 10, 0, 'ENDBLK'])), 0.01);
    expect([flat[0]!.closed, far(flat, oval) < 0.01]).toEqual([true, true]);
    // 무게가 1, √½, 1인 2차 스플라인은 꼭 4분의 1원이다
    const quarter = runs(read(file([0, 'SPLINE', 8, 'A', 70, 4, 71, 2, 72, 6, 73, 3, 74, 0, 40, 0, 40, 0, 40, 0, 40, 1, 40, 1, 40, 1, 41, 1, 41, Math.SQRT1_2, 41, 1, 10, 10, 20, 0, 30, 0, 10, 10, 20, 10, 30, 0, 10, 0, 20, 10, 30, 0])), 0.001);
    const s = quarter[0]!.segs;
    expect([[s[0]!.ax, s[0]!.ay, s.at(-1)!.bx, s.at(-1)!.by].map((v) => round(v)), s.every((q) => Math.abs(segEdge(q).r - 10) < 1e-6)]).toEqual([[10, 0, 0, 10], true]);
  });
  it('단위 · 레이어 · 세기만 하는 것을 돌려준다. 종이 공간과 보이지 않는 것은 뺀다', () => {
    const line = (layer: string, ...more: (string | number)[]): (string | number)[] => [0, 'LINE', 8, layer, 10, 0, 20, 0, 11, 1, 21, 0, ...more];
    const d = read(file([...line('CUT'), ...line('OFF'), ...line('CUT', 67, 1), ...line('CUT', 60, 1), ...line('CUT', 30, 0, 31, 5), 0, 'TEXT', 8, 'T', 1, 'A', 0, 'DIMENSION', 8, 'T', 0, 'HATCH', 8, 'T', 0, 'POINT', 8, 'T', 0, 'CIRCLE', 8, 'CUT', 10, 0, 20, 0, 40, 1, 210, 1, 220, 0, 230, 0, 0, 'INSERT', 8, 'CUT', 2, 'NONE', 10, 0, 20, 0, 0, '3DSOLID', 8, 'CUT'], [], [9, '$INSUNITS', 70, 1], [0, 'TABLE', 2, 'LAYER', 0, 'LAYER', 2, 'CUT', 70, 0, 62, 7, 0, 'LAYER', 2, 'OFF', 70, 0, 62, -3, 0, 'ENDTAB']));
    expect([d.unit, d.layers, d.skipped]).toEqual(['inch', [{ name: 'CUT', shown: true, count: 1 }, { name: 'OFF', shown: false, count: 1 }], { slope: 1, text: 1, size: 1, hatch: 1, point: 1, tilt: 1, block: 1, other: 1 }]);
    expect([read(file(line('0'), [], [9, '$INSUNITS', 70, 0])).unit, read(file(line('0'))).unit, read(file(line('0'), [], [9, '$INSUNITS', 70, 14])).unit]).toEqual([null, null, 14]);
  });
  it('읽지 못하는 파일은 무엇인지 말한다', () => {
    const fault = (t: string): unknown => ((r) => (r.ok ? 'ok' : [r.fault, r.line]))(run(readDxf(t)));
    expect([fault('AutoCAD Binary DXF\r\n\u001a\0'), fault('AC1032\0\0'), fault('%\nG21\n'), fault('  0\nSECTION\n  2\nENTITIES\n  0\nLINE\nX\n5\n')]).toEqual([['binary', -1], ['dwg', -1], ['none', -1], ['broken', 8]]);
  });
});

/** 점들을 이은 토막(낱개의 선으로) */
const lines = (l: readonly (readonly [number, number])[], closed = true): Run[] => l.slice(0, closed ? undefined : -1).map(([ax, ay], k) => ({ layer: '0', closed: false, single: true, segs: [{ ax, ay, bx: l[(k + 1) % l.length]![0], by: l[(k + 1) % l.length]![1], bulge: 0 }] }));
const poly = (l: readonly (readonly [number, number, number?])[]): Run => ({ layer: '0', closed: true, single: false, segs: l.map(([ax, ay, bulge = 0], k) => ({ ax, ay, bx: l[(k + 1) % l.length]![0], by: l[(k + 1) % l.length]![1], bulge })) });
const box = (x: number, y: number, w: number, h: number): [number, number][] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const join = (l: Run[], reach = 0.01): Outlines => run(outlinesOf(l, reach));
const said = (o: Outlines): unknown[] => [o.loops.length, o.open.length, o.notes.map((n) => [n.text, round(n.x, 100), round(n.y, 100)])];

describe('윤곽 잇기', () => {
  it('뒤섞이고 방향이 제각각인 선을 넣은 거리 안에서 잇는다. 넘게 벌어지면 자리를 말하고 잇지 않는다', () => {
    const l = lines(box(0, 0, 10, 5));
    const mixed = [l[2]!, l[0]!, { ...l[1]!, segs: [{ ax: 10, ay: 5, bx: 10, by: 0, bulge: 0 }] }, l[3]!];
    expect(said(join(mixed))).toEqual([1, 0, []]);
    const gap = (by: number): Outlines => join([l[0]!, l[1]!, l[2]!, { ...l[3]!, segs: [{ ax: 0, ay: 5, bx: 0, by, bulge: 0 }] }]);
    const wide = gap(0.02);
    expect([said(gap(0.008)), gap(0.008).loops[0]!.box.map((v) => round(v, 1e3)), wide.loops.length, wide.notes.map((n) => [n.text, round(n.gap, 1e3)])]).toEqual([[1, 0, []], [0, 0, 10, 5], 0, [['open', 0.02]]]);
    // 넣은 거리보다 짧은 토막도 제 차례에 이어진다
    const tiny = lines([[0, 0], [10, 0], [10, 5], [9.995, 5], [0, 5]]);
    expect([join(tiny).loops[0]!.edges.length, join(tiny).notes]).toEqual([5, []]);
  });
  it('똑같이 겹친 선은 하나만 쓰고, 셋이 만나는 데와 스스로 가로지르는 데는 자리를 말하고 쓰지 않는다', () => {
    const l = lines(box(0, 0, 10, 5));
    expect(said(join([...l, l[1]!, { ...l[2]!, segs: [{ ax: 0, ay: 5, bx: 10, by: 5, bulge: 0 }] }]))).toEqual([1, 0, [['same', 10, 0], ['same', 0, 5]]]);
    expect(said(join([poly(box(0, 0, 4, 4)), poly(box(0, 0, 4, 4))]))).toEqual([1, 0, [['same', 0, 0]]]);
    expect(said(join([...l, ...lines([[10, 0], [15, -3]], false)]))[2]).toContainEqual(['fork', 10, 0]);
    // 나비넥타이
    expect(said(join([poly([[0, 0], [10, 10], [10, 0], [0, 10]])]))).toEqual([0, 1, [['cross', 5, 5]]]);
    // 폴리선의 변 위에 짧게 다시 그은 선
    expect(said(join([poly(box(0, 0, 10, 5)), ...lines([[2, 0], [6, 0]], false)]))[2]).toContainEqual(['lap', 2.25, 0]);
    // 변을 함께 쓰는 네모 아홉: 가운데 것의 네 변은 모두 이웃의 것과 겹치지만 제 윤곽이다
    const cells = [0, 1, 2].flatMap((x) => [0, 1, 2].map((y) => poly(box(x * 3, y * 3, 3, 3))));
    expect([join(cells).loops.length, join(cells).notes.some((n) => n.text === 'same' || n.text === 'pair')]).toEqual([9, false]);
  });
  it('몇 겹 안에 들었는지와 온 원, 가로지르는 두 윤곽', () => {
    const hole = (x: number, y: number, r: number): Run => poly([[x + r, y, 1], [x - r, y, 1]]);
    const o = join([hole(30, 10, 3), poly(box(0, 0, 60, 40)), poly(box(10, 5, 30, 25)), hole(50, 20, 3)]);
    expect(o.loops.map((l) => [round(l.area, 10), l.depth, l.parent, l.circle && [round(l.circle.x), round(l.circle.y), round(l.circle.r)]])).toEqual([[2400, 0, -1, null], [750, 1, 0, null], [28.3, 2, 1, [30, 10, 3]], [28.3, 1, 0, [50, 20, 3]]]);
    expect([said(join([poly(box(0, 0, 10, 10)), poly(box(8, 4, 10, 2))]))[2], join([poly(box(0, 0, 10, 10)), poly(box(10, 2, 5, 5))]).notes.map((n) => n.text)]).toEqual([[['pair', 10, 4]], ['lap']]);
  });
  it('원호로 불룩한 데의 안팎을 도는 횟수로 가린다. 옮기고 돌리면 고른 점이 원점이 된다', () => {
    // 위 변이 반지름 5의 반원으로 부푼 네모
    const l = join([poly([[0, 0], [10, 0], [10, 4, 1], [0, 4]])]).loops[0]!;
    expect([[5, 8.9], [5, 9.1], [0.5, 6], [5, 2], [-0.1, 2]].map(([x, y]) => windingOf(l.edges, x!, y!))).toEqual([1, 0, 1, 1, 0]);
    // 반원의 가운데는 그 현 위에 있다
    expect(windingOf(l.edges, 5, 4)).toBe(1);
    expect(boxOf(placed(l.edges, 10, 0, Math.PI / 2)).map((v) => round(v))).toEqual([-9, -10, 0, 0]);
  });
});

describe('떨어진 길', () => {
  const rim = (l: readonly Edge[]): Rim[] => l.map((e) => ({ e, side: 1 as const }));
  it('거의 접한(0.05도 꺾인) 두 변에서도 안쪽 길이 하나로 닫힌다', () => {
    // 아래 변의 가운데가 0.0087 안으로 들어왔다
    const l = join([poly([[0, 0], [10, 0.0087], [20, 0], [20, 12], [0, 12]])]).loops[0]!;
    const got = [2, 3, 4.5].map((d) => run(ringsAt(rim(l.edges), d, true)).map((c) => c.closed));
    expect(got).toEqual([[true], [true], [true]]);
  });
  it('반지름이 수백 m인 원호가 있어도 칸을 온 원만큼 훑지 않는다', () => {
    const [w, sag] = [30, 0.0002];
    const l = join([poly([[0, 0], [w, 0, (2 * sag) / w], [w, 20], [0, 20]])]).loops[0]!;
    expect([l.edges.some((e) => e.r > 1e5), run(ringsAt(rim(l.edges), 3, true)).map((c) => [c.closed, boxOf(c.edges).map((v) => round(v, 100))])]).toEqual([true, [[true, [3, 3, 27, 17]]]]);
  });
  it('폭이 공구보다 0.0005 좁게 그린 홈은 다른 데에 못 들어가는 목이 남아도 들어간다', () => {
    // 4보다 좁은 안쪽 셋(위 · 아래 · 왼쪽)과 꼭 4인 오른쪽 끝의 둘
    const CEE = loop([[20, 18], [44, 18], [44, 22], [40.85, 22], [40.85, 21.99], [23.15, 21.99], [23.15, 32.01], [40.85, 32.01], [40.85, 32], [44, 32], [44, 36], [20, 36]]);
    const c = made(jobOf({ kind: 'cavity', tool: { ...T1, dia: 4.0005 }, side: 2, enter: 'plunge', floor: -3, draw: draw([CEE], { stop: false }) }));
    const near = (x: number, y: number): boolean => c.draw!.wall.some((e) => distanceTo(e, x, y) < 0.01);
    expect([near(42, 20), near(42, 34)]).toEqual([true, true]);
  });
  it('점에서 본 가장 큰 값보다 조금 낮은 봉우리가 점 사이에서 더 높을 수 있다', () => {
    // 길이 10의 토막을 1마다 본다: 2.05에 높이 3, 7.5에 높이 3.4인 봉우리(기울기 1)
    const e = lineEdge(0, 0, 10, 0);
    const at = (_: Edge, s: number): number => Math.max(3 - Math.abs(10 * s - 2.05), 3.4 - Math.abs(10 * s - 7.5));
    const top = peak(Array.from({ length: 11 }, (_, k) => ({ e, s: k / 10, t: at(e, k / 10) })), 1, at);
    expect([round(top.s), round(top.t)]).toEqual([0.75, 3.4]);
  });
  it('가장 깊은 점과, 두 토막 사이의 거리', () => {
    const d = deepest([0, 0, 40, 10], (x, y) => Math.min(x, 40 - x, y, 10 - y), 0.01);
    expect(Math.abs(d.d - 5) < 0.01).toBe(true);
    // 원의 가장 가까운 점이 끝이 아니라 옆구리인 것 · 두 원 · 안에 든 원 · 만나는 것
    const half = arcEdge(0, 0, 5, 0, Math.PI);
    expect([apart(half, lineEdge(-9, 7, 9, 7)), apart(half, arcEdge(0, 12, 4, Math.PI, Math.PI)), apart(arcEdge(0, 0, 5, 0, 3), arcEdge(1, 0, 2, -1, 2)), apart(half, lineEdge(0, 0, 0, 9))].map((v) => round(v))).toEqual([2, 3, 2, 0]);
  });
});

// ───────────────────────── 짓기 ─────────────────────────
const T1 = { call: '1', h: null, dia: 10, spin: 3000, feed: 600, plunge: 200 };
const base: CraftPart = { kind: 'outline', tool: T1, top: null, floor: -10, down: 4, side: 5, leave: 0, under: 0, way: 'climb', enter: 'ramp', angle: 5, x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 1, start: 0, nx: 1, ny: 1, px: 0, py: 0, cycle: 'drill', q: 0 };
const loop = (l: readonly (readonly [number, number, number?])[]): Edge[] => join([poly(l)]).loops[0]!.edges;
const draw = (loops: Edge[][], more: Partial<CraftDraw> = {}): CraftDraw => ({ loops, islands: [], whole: true, tabs: null, stop: true, spots: [], ...more });
const jobOf = (p: Partial<CraftPart>): CraftJob => ({ stock: { x: 100, y: 80, top: 0, bottom: -10 }, origin: 'corner', safe: 50, gap: 2, clear: 3, parts: [{ ...base, ...p }], mm: 1 });
const headOf = (dialect: CraftDialect, more: Partial<CraftHead> = {}): CraftHead => ({ dialect, inch: false, wcs: 'G54', cool: false, ...more });
const made = (j: CraftJob): CraftCut => {
  const r = run(makeCraft(j));
  if (!r.ok) throw new Error(JSON.stringify(r.whys));
  return r.cuts[0]!;
};
const seen = (j: CraftJob, head = headOf('fanuc'), asked = j, spoil = (t: string): string => t): CraftSeen => {
  const cuts = [made(j)];
  const w = writeCraft(j, cuts, head);
  const nc = parseForView(head.dialect === 'heidenhain' ? 'a.h' : 'a.nc', new TextEncoder().encode(spoil(w.text)), (head.dialect === 'heidenhain' ? {} : { dialect: head.dialect, lathe: false }) as never).nc as never as CraftDoc;
  return run(checkCraft(asked, cuts, w, head, nc));
};
const why = (p: Partial<CraftPart>): unknown => ((r) => (r.ok ? 'ok' : r.whys.map((w) => [w.text, ...w.at.map((x) => round(x, 1e3))])))(run(makeCraft(jobOf(p))));
const low = (c: CraftCut): number[] => {
  const l = c.steps.filter((s) => s.how === 2 && Math.abs(s.z + 10) < 1e-9);
  return [Math.min(...l.map((s) => s.x)), Math.min(...l.map((s) => s.y)), Math.max(...l.map((s) => s.x)), Math.max(...l.map((s) => s.y))].map((v) => round(v, 1e3));
};
/** 60 × 40에서 오른쪽 위 30 × 20을 뺀 것. 안쪽 귀는 (50, 40) */
const ELL = [[20, 20], [80, 20], [80, 40], [50, 40], [50, 60], [20, 60]] as const;

describe('도면의 윤곽으로 짓기', () => {
  it('둘레만 한 줄: 윤곽에서 공구 반지름만큼 밖을 돌고, 공구가 닿지 못하는 안쪽 귀를 두께와 함께 말한다', () => {
    // 직각의 귀에 남는 살은 5(√2 − 1)
    expect(why({ draw: draw([loop(ELL)], { whole: false }) })).toEqual([['left', 1, 2.071, 50, 40]]);
    const j = jobOf({ draw: draw([loop(ELL)], { whole: false, stop: false }) });
    const c = made(j);
    expect([low(c), c.draw!.left.map((l) => [round(l.x), round(l.y), round(l.t, 1e3), l.neck]), c.layers]).toEqual([[15, 15, 85, 65], [[50, 40, 2.071, false]], 3]);
    const s = seen(j);
    expect(s.ok && [s.facts[0]!.size.map((v) => round(v, 100)), round(s.facts[0]!.thick, 1e3)]).toEqual([[60, 40], 2.071]);
    // 하향이면 부품이 가는 쪽의 오른쪽에 있다: 시계로 돈다
    const turn = (way: CraftPart['way']): number => ((l) => Math.sign(l.reduce((q, p, k) => ((n) => q + p.x * n.y - n.x * p.y)(l[(k + 1) % l.length]!), 0)))(made(jobOf({ way, enter: 'plunge', draw: draw([loop(ELL)], { whole: false, stop: false }) })).steps.filter((p) => p.how === 2 && p.z > -4));
    expect([turn('climb'), turn('up')]).toEqual([-1, 1]);
  });
  it('섬이 있는 포켓: 섬과 벽을 모두 지나지 않고, 공구보다 좁은 목은 맞은편을 파지 않고 말한다', () => {
    const wall = loop(box(10, 10, 80, 60));
    const isle = loop([[45, 40, 1], [55, 40, 1]]);
    const got = seen(jobOf({ kind: 'cavity', draw: draw([wall], { islands: [isle], stop: false }) }));
    expect(got.ok && [got.facts[0]!.size.map((v) => round(v, 100)), round(got.facts[0]!.thick, 1e3)]).toEqual([[80, 60], 2.071]);
    // 섬이 벽에서 8 떨어져 있으면 지름 10이 지나가지 못한다: 원의 옆에 남는 살의 가장 두꺼운 데는 그 사이의 벽이다
    const near = loop([[45, 23, 1], [55, 23, 1]]);
    const tight = made(jobOf({ kind: 'cavity', draw: draw([wall], { islands: [near], stop: false }) }));
    expect([tight.draw!.left.filter((l) => l.neck).map((l) => [round(l.x, 1), round(l.y, 10)]), seen(jobOf({ kind: 'cavity', draw: draw([wall], { islands: [near], stop: false }) })).ok]).toEqual([[[50, 10]], true]);
    // 겹의 사이를 공구 반지름보다 넓게 넣어도 한가운데가 남지 않는다
    for (const side of [2, 6, 9.8]) expect([side, seen(jobOf({ kind: 'cavity', side, enter: 'helix', draw: draw([loop([[10, 10], [60, 10], [60, 45, 0.3], [10, 45]])], { stop: false }) })).ok]).toEqual([side, true]);
  });
  it('폭이 공구와 꼭 같은 키 홈도 어느 각에서든 짓는다: 가운데 선을 따라 오가며 내려간다', () => {
    // 가운데 사이 20, 폭 10의 홈을 30도로
    const [c, q] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    const at = (u: number, v: number, b?: number): [number, number, number?] => [40 + u * c - v * q, 40 + u * q + v * c, b];
    const slot = loop([at(-10, -5), at(10, -5, 1), at(10, 5), at(-10, 5, 1)]);
    const j = jobOf({ kind: 'cavity', draw: draw([slot]) });
    const got = made(j);
    const off = Math.max(...got.steps.map((s) => Math.abs((s.y - 40) * c - (s.x - 40) * q)));
    // 소수 네 자리로 반올림한 도면이면 폭이 0.0001 좁다
    const tight = loop([[30, 20], [60, 20.0001], [60, 29.9999, 0], [30, 29.9999]]);
    expect([why({ kind: 'cavity', draw: draw([tight], { stop: false }) }), why({ kind: 'cavity', draw: draw([loop([[30, 20], [60, 20.001], [60, 29.999], [30, 29.999]])], { stop: false }) })]).toEqual(['ok', [['tight', 30, 20, 10]]]);
    expect([got.draw!.left, off < 1e-3, seen(j).ok, why({ kind: 'cavity', leave: 0.1, draw: draw([slot]) })]).toEqual([[], true, true, [['tight', expect.any(Number), expect.any(Number), 10]]]);
  });
  it('두 방을 잇는 좁은 데는 넣은 폭보다 넓게 먹는다고 자리와 함께 말한다', () => {
    // 30 × 30의 방 둘을 폭 12의 길로 이었다
    const rooms = loop([[10, 20], [40, 20], [40, 29], [60, 29], [60, 20], [90, 20], [90, 50], [60, 50], [60, 41], [40, 41], [40, 50], [10, 50]]);
    const two: Partial<CraftPart> = { kind: 'cavity', side: 4, enter: 'plunge', draw: draw([rooms], { stop: false }) };
    const c = made(jobOf(two));
    expect([c.draw!.dives, c.over > 4, c.draw!.wide.some((w) => w.x > 35 && w.x < 65), seen(jobOf(two)).ok]).toEqual([2, true, true, true]);
    const plain = made(jobOf({ kind: 'cavity', side: 4, draw: draw([loop(box(10, 10, 60, 40))], { stop: false }) }));
    expect([plain.over <= 4 + 1e-6, plain.draw!.wide]).toEqual([true, []]);
  });
  it('소재 끝까지: 소재 밖에서 들어오고, 목이 좁은 만은 따로 연다', () => {
    const c = made(jobOf({ draw: draw([loop(ELL)], { stop: false }) }));
    expect([c.draw!.dives, c.over <= 5 + 1e-6, seen(jobOf({ draw: draw([loop(ELL)], { stop: false }) })).ok]).toEqual([0, true, true]);
    // 입이 8이고 안이 24 × 24인 만
    const bay = loop([[20, 20], [80, 20], [80, 36], [70, 36], [70, 28], [46, 28], [46, 52], [70, 52], [70, 44], [80, 44], [80, 60], [20, 60]]);
    const j = jobOf({ draw: draw([bay], { stop: false }) });
    expect([made(j).draw!.dives, seen(j).ok]).toEqual([1, true]);
    // 입이 공구보다 조금 넓으면 만의 가운데에서 입으로 곧게 빠져나갈 수 있다: 벽이 없는 바깥으로 끝없이 재지 않는다
    const wide = loop([[20, 20], [80, 20], [80, 34.75], [70, 34.75], [70, 28], [46, 28], [46, 52], [70, 52], [70, 45.25], [80, 45.25], [80, 60], [20, 60]]);
    const w = jobOf({ draw: draw([wide], { stop: false }) });
    expect([made(w).draw!.dives, seen(w).ok]).toEqual([1, true]);
    // 둘레만 돌 때는 만의 안을 돌아 조각을 떨어뜨리지 않고, 남는다고 말한다
    const ring = made(jobOf({ draw: draw([bay], { whole: false, stop: false }) }));
    expect([ring.draw!.left.some((l) => l.neck), ring.steps.some((s) => s.how === 2 && s.x > 48 && s.x < 66 && s.y > 30 && s.y < 50)]).toEqual([true, false]);
  });
  it('붙임살: 그 자리에서 바닥 위 넣은 높이로 들고, 지난 뒤에는 비스듬히 오가며 내려간다', () => {
    const j = jobOf({ draw: draw([loop(box(20, 20, 60, 40))], { whole: false, tabs: { at: [0.15, 0.65], width: 6, height: 2 } }) });
    const c = made(j);
    // 둘레 200의 15%는 아래 변의 X50, 65%는 위 변의 X50
    expect(c.draw!.tabs.map((t) => [round(t.x), round(t.y)])).toEqual([[50, 20], [50, 60]]);
    // 홈의 가운데 길에서 공구가 드는 길이는 폭 6 + 지름 10
    const up = c.steps.flatMap((s, k) => (s.how === 2 && Math.abs(s.z + 8) < 1e-9 && Math.abs(c.steps[k - 1]!.z + 8) < 1e-9 ? [[c.steps[k - 1]!.x, s.x].map((v) => round(v, 100))] : []));
    expect(up).toEqual(expect.arrayContaining([[58, 42], [42, 58]]));
    // 곧게 살 속으로 내려가는 데가 없다: Z만 내려가는 줄은 이미 깎은 높이까지다
    const drops = c.steps.flatMap((s, k) => (k && s.how === 1 && s.x === c.steps[k - 1]!.x && s.y === c.steps[k - 1]!.y && s.z < 0 ? [round(s.z)] : []));
    expect([drops, seen(j).ok]).toEqual([[], true]);
    const asked = (tabs: CraftDraw['tabs']): string => ((r) => (r.ok ? 'ok' : r.fault))(seen(j, headOf('fanuc'), { ...j, parts: [{ ...j.parts[0]!, draw: { ...j.parts[0]!.draw!, tabs } }] }));
    expect([asked({ at: [0.15, 0.65], width: 6.5, height: 2 }), asked({ at: [0.15, 0.65], width: 6, height: 2.1 })]).toEqual(['tab', 'tab']);
    expect([why({ draw: draw([loop(box(20, 20, 60, 40))], { whole: false, tabs: { at: [0.1], width: 6, height: 10 } }) }), why({ draw: draw([loop(box(20, 20, 60, 40))], { whole: false, tabs: { at: [0.1, 0.12], width: 6, height: 2 } }) })]).toEqual([[['tab-high', 10, 10]], [['tab-fit', 44, 20]]]);
  });
  it('붙임살의 두께는 정말 남는 살의 것이다: 소재의 바닥보다 아래까지 깎으면 소재의 바닥에서, 위에서 멈추면 그 바닥에서 잰다', () => {
    const cutTo = (floor: number, height: number, under = 0): Partial<CraftPart> => ({ floor, under, draw: draw([loop(box(20, 20, 60, 40))], { whole: false, tabs: { at: [0.15, 0.65], width: 6, height } }) });
    /** 붙임살의 가운데(X50 Y15와 X50 Y65)를 지나는 가장 낮은 높이, 그 밖의 가장 낮은 높이, 다시 읽어 잰 살의 아래와 위 */
    const got = (p: Partial<CraftPart>): unknown[] => {
      const j = jobOf(p);
      const [c, back] = [made(j), seen(j)];
      const over = c.steps.flatMap((s, k) => (k && s.how === 2 && s.y === c.steps[k - 1]!.y && Math.min(s.x, c.steps[k - 1]!.x) < 50 && Math.max(s.x, c.steps[k - 1]!.x) > 50 ? [Math.min(s.z, c.steps[k - 1]!.z)] : []));
      return [round(Math.min(...over)), round(Math.min(...c.steps.map((s) => s.z))), back.ok && back.facts[0]!.tab?.map((v) => round(v, 1e3))];
    };
    expect([
      // 소재의 바닥은 −10: 0.5를 더 깎아도 1.5가 남고, 높이가 더 깎는 깊이와 같아도 남는다
      got(cutTo(-10.5, 1.5)),
      got(cutTo(-10.5, 0.5)),
      // 바닥에 살을 남기는 것은 깎는 바닥이 −10.2다
      got(cutTo(-10.5, 1, 0.3)),
      // 소재 안에서 멈추면 깎는 바닥에서
      got(cutTo(-6, 1.5)),
      got(cutTo(-6.5, 1.5, 0.5)),
    ]).toEqual([[-8.5, -10.5, [-10, -8.5]], [-9.5, -10.5, [-10, -9.5]], [-9, -10.2, [-10, -9]], [-4.5, -6, [-6, -4.5]], [-4.5, -6, [-6, -4.5]]]);
    // 넣은 두께가 그 자리의 살보다 얇아야 한다: 소재 전부는 10, 6만 깎으면 6
    expect([why(cutTo(-10.5, 10)), why(cutTo(-10.5, 9.9)), why(cutTo(-6, 6))]).toEqual([[['tab-high', 10, 10]], 'ok', [['tab-high', 6, 6]]]);
    // 넣은 것보다 0.5 얇게 남는 길(깎는 바닥에서 잰 것)은 열리지 않는다
    const thin = seen(jobOf(cutTo(-10.5, 1)), headOf('fanuc'), jobOf(cutTo(-10.5, 1.5)));
    expect(thin.ok ? 'ok' : thin.fault).toBe('tab');
  });
  it('부품을 잘라 내는 가공: 붙임살 없이 소재의 바닥까지 도는 바깥 둘레. 뒤에 더 깎는 가공의 차례를 센다', () => {
    const tabs = { at: [0.15], width: 6, height: 2 };
    const off = (p: Partial<CraftPart> = {}): CraftPart => ({ ...base, floor: -10.5, draw: draw([loop(box(20, 20, 60, 40))], { whole: false }), ...p });
    const pocket: CraftPart = { ...base, kind: 'round', x: 50, y: 40, w: 20, floor: -5 };
    const job = (...parts: CraftPart[]): CraftJob => ({ ...jobOf({}), parts });
    const cuts = (...parts: CraftPart[]): unknown[] => {
      const r = run(makeCraft(job(...parts)));
      if (!r.ok) throw new Error(JSON.stringify(r.whys));
      return run(partedBy(job(...parts), r.cuts)).map((q) => [q.part, q.after, q.tab]);
    };
    const [square, disc] = [{ ...off(), kind: 'boss' as const, draw: null, x: 50, y: 40, w: 60, l: 40 }, { ...off(), kind: 'disc' as const, draw: null, x: 50, y: 40, w: 60 }];
    expect([
      cuts(off(), pocket, pocket),
      cuts(pocket, off({ draw: draw([loop(box(20, 20, 60, 40))]) }), pocket),
      cuts(square, pocket),
      cuts(disc, pocket),
      // 바닥에 남길 살이 소재의 바닥 위에 남는 것 · 붙임살을 둔 것 · 끝에 자르는 것 · 소재 안에서 멈추는 것
      cuts(off({ floor: -10, under: 0.2 }), pocket),
      cuts(off({ draw: draw([loop(box(20, 20, 60, 40))], { whole: false, tabs }) }), pocket),
      cuts(pocket, off()),
      cuts(off({ floor: -9.9 }), pocket),
    ]).toEqual([[[0, [1, 2], true]], [[1, [2], false]], [[0, [1], false]], [[0, [1], false]], [], [], [[1, [], true]], []]);
  });
  it('짓지 않는 까닭: 고른 것끼리의 사이와 공구의 크기', () => {
    const [plate, hole] = [loop(box(10, 10, 60, 40)), loop(box(20, 20, 20, 20))];
    expect([
      why({ draw: draw([plate, hole]) }),
      why({ kind: 'cavity', draw: draw([hole], { islands: [plate] }) }),
      why({ kind: 'cavity', draw: draw([loop(box(10, 10, 9, 30))]) }),
      why({ draw: draw([plate, loop(box(60, 30, 20, 40))]) }),
      why({ draw: draw([loop(box(50, 10, 60, 40))]) }),
      why({ kind: 'cavity', enter: 'helix', draw: draw([loop([[10, 20], [40, 20, 1], [40, 32], [10, 32, 1]])]) }),
      why({ kind: 'marks', draw: draw([]) }),
    ]).toEqual([[['nest', 20, 20]], [['stray', 10, 10]], [['tight', 10, 10, 10]], [['cross-loops', 70, 30]], [['out']], [['deep-helix', expect.any(Number), 26, 12, 15]], [['none']]]);
  });
  it('다음 가공은 앞의 도면의 포켓이 깎은 데 안에 통째로 들 때만 그 바닥에서 시작한다: 섬이나 벽에 걸치면 소재의 윗면부터', () => {
    const rough = { ...base, kind: 'cavity' as const, floor: -5, draw: draw([loop(box(10, 10, 80, 60))], { islands: [loop(box(48, 36, 4, 8))], stop: false }) };
    const top = (loops: Edge[][]): number => {
      const r = run(makeCraft({ ...jobOf({}), parts: [rough, { ...rough, floor: -8, draw: draw(loops, { stop: false }) }] }));
      return r.ok ? r.cuts[1]!.top : NaN;
    };
    const round: CraftPart = { ...rough, kind: 'round', draw: null, x: 30, y: 40, w: 20, floor: -8 };
    const tops = (x: number): number => ((r) => (r.ok ? r.cuts[1]!.top : NaN))(run(makeCraft({ ...jobOf({}), parts: [rough, { ...round, x }] })));
    // 긴 변의 가운데만 섬을 지나는 것(네 귀와 4분점은 모두 비어 있다)과 섬을 품은 것
    expect([top([loop(box(15, 15, 25, 50))]), top([loop([[15, 20], [85, 20], [85, 40], [15, 40]])]), top([loop(box(20, 20, 60, 40))]), top([loop(box(10, 10, 30, 30))]), tops(30), tops(48), tops(15)]).toEqual([-5, 0, 0, 0, -5, 0, 0]);
  });
  it('구멍은 가까운 것부터 차례로 뚫는다', () => {
    const c = made(jobOf({ kind: 'marks', tool: { ...T1, dia: 5 }, draw: draw([], { spots: [[90, 70], [10, 10], [50, 40], [20, 12]] }) }));
    expect(c.holes).toEqual([[10, 10], [20, 12], [50, 40], [90, 70]]);
  });
  it('일곱 컨트롤러와 인치에서 다시 읽은 길이 윤곽과 같다', () => {
    const j = (k: number): CraftJob => {
      const v = (x: number): number => x / k;
      const l = (q: readonly (readonly [number, number, number?])[]): Edge[] => loop(q.map(([x, y, b]) => [v(x), v(y), b] as const));
      const p: CraftPart = { ...base, tool: { ...T1, dia: v(6), feed: v(600), plunge: v(200) }, floor: v(-10), down: v(4), side: v(3) };
      return { stock: { x: v(100), y: v(80), top: 0, bottom: v(-10) }, origin: 'corner', safe: v(50), gap: v(2), clear: v(3), mm: k, parts: [{ ...p, kind: 'cavity', floor: v(-5), draw: draw([l([[30, 30, -0.2], [70, 30], [70, 50, 1], [30, 50]])], { islands: [l([[45, 42, 1], [52, 42, 1]])], stop: false }) }, { ...p, draw: draw([l([[15, 15], [85, 15, 0.4], [85, 65], [15, 65, 0.1]])], { whole: false, tabs: { at: [0.2, 0.7], width: v(5), height: v(2) } }) }] };
    };
    const bad = CRAFT_DIALECTS.flatMap((d) => [1, 25.4].flatMap((k) => {
      const [q, head] = [j(k), headOf(d, { inch: k > 1 })];
      const cuts = ((r) => (r.ok ? r.cuts : []))(run(makeCraft(q)));
      const w = writeCraft(q, cuts, head);
      const nc = parseForView(d === 'heidenhain' ? 'a.h' : 'a.nc', new TextEncoder().encode(w.text), (d === 'heidenhain' ? {} : { dialect: d, lathe: false }) as never).nc as never as CraftDoc;
      const s = run(checkCraft(q, cuts, w, head, nc));
      return cuts.length === 2 && s.ok ? [] : [[d, k, s]];
    }));
    expect(bad).toEqual([]);
  });
  it('다시 읽은 길이 도면의 윤곽과 다르면 내지 않는다', () => {
    const j = jobOf({ kind: 'cavity', draw: draw([loop(box(20, 20, 50, 40))], { islands: [loop(box(40, 35, 10, 10))], stop: false }) });
    const other = (loops: Edge[][], islands: Edge[][]): string => ((r) => (r.ok ? 'ok' : r.fault))(seen(j, headOf('fanuc'), { ...j, parts: [{ ...j.parts[0]!, draw: { ...j.parts[0]!.draw!, loops, islands } }] }));
    const isle = [loop(box(40, 35, 10, 10))];
    expect([other([loop(box(20, 20, 50, 40))], isle), other([loop(box(20, 20, 49.98, 40))], isle), other([loop(box(20, 20, 50.02, 40))], isle), other([loop(box(20, 20, 50, 40))], []), other([loop(box(20, 20, 50, 40))], [loop(box(40.02, 35, 10, 10))]), other([loop(box(20, 20, 50, 40))], [loop(box(40, 35, 9.98, 10))])]).toEqual(['ok', 'over', 'left', 'island', 'over', 'left']);
  });
});

it('비스듬히 도는 원호를 여럿 이어도 Heidenhain의 끝점이 어긋나지 않는다: 적은 각만큼 돌면 끝점에 떨어지는 중심을 적는다', () => {
  const w = new NcWriter(true, false, false);
  w.now = { x: 20, y: 0, z: 0 };
  let worst = 0;
  for (let k = 1; k <= 60; k++) {
    const a = k * 0.137;
    const [x, y] = [20 * Math.cos(a), 20 * Math.sin(a)];
    w.coil(x, y, -k * 0.1, { cx: 0, cy: 0, sweep: 0.137 }, 100);
    worst = Math.max(worst, Math.hypot(w.now.x - x, w.now.y - y));
  }
  expect([worst < 0.0015, w.lines.filter((l) => l.startsWith('CP IPA')).length]).toEqual([true, 60]);
});

it('지름이 홀수 칸인 반원은 어느 중심으로도 두 반지름이 한 칸 어긋난다: 나눠 적는다(평평한 것과 비스듬한 것)', () => {
  const worst = (go: (w: NcWriter) => void): [number, number] => {
    const w = new NcWriter(false, false, true);
    w.now = { x: 1.9291, y: 1.0275, z: 0 };
    go(w);
    let [far, from] = [0, { x: 1.9291, y: 1.0275 }];
    for (const p of w.plan) {
      far = Math.max(far, Math.abs(Math.hypot(from.x - p.arc!.cx, from.y - p.arc!.cy) - Math.hypot(p.x - p.arc!.cx, p.y - p.arc!.cy)));
      from = p;
    }
    return [w.plan.length, far];
  };
  const arc = { cx: 1.9291, cy: 1.06295, sweep: Math.PI };
  const all = [worst((w) => w.bend(1.9291, 1.0984, 0, arc, 5)), worst((w) => w.coil(1.9291, 1.0984, -0.02, arc, 5))];
  expect(all.map(([n, far]) => [n, far < 0.75e-4])).toEqual([[2, true], [2, true]]);
});
