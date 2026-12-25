/**
 * 610차: 여러 면에서 깎은 모양을 한 덩어리로(src/sim/whole.ts · src/app/whole.ts).
 *
 * 소재는 40 × 40 × 40 정육면체(X · Y −20 ~ 20, Z −40 ~ 0)이고 칸은 1이다. 높이 지도의 벽은 한 칸 안에서 비스듬하므로, 홈의 벽을 칸의 가운데(±4.5)에 두어 부피가 손셈과 꼭 같게 한다.
 * 612차: 이음매(stitch.ts)가 늘 닫히는지와, 그때까지 모든 면에서 깎인 소재로 잰 깎는 양(load.ts)도 여기서 본다.
 * 부피의 답은 깎은 네모의 곱셈이고, 안팎의 답은 홈과 구멍의 식이다(앱의 높이 지도를 답으로 쓰지 않는다). 무작위 견줌은 README 개발 610차 문단에 적었다(저장소 밖).
 */
import { describe, expect, it } from 'vitest';
import { wholePlan, wholeStock } from '../src/app/whole';
import { parseForView } from '../src/app/payload';
import type { NcPayload } from '../src/app/protocol';
import { faceAt, faceBack, faceMoves, faceRows, firstCut } from '../src/sim/face';
import { gridFor } from '../src/sim/grid';
import { cutSpeeds, cutStages, type LoadInput, type SimLoad } from '../src/sim/load';
import type { SimUpdate } from '../src/sim/protocol';
import { SimRunner } from '../src/sim/runner';
import type { SimBox } from '../src/sim/setup';
import { stitch, type SeamPart } from '../src/sim/stitch';
import type { SimTool } from '../src/sim/tool';
import { wholeMesh, type WholeResult } from '../src/sim/whole';

const BOX: SimBox = { min: [-20, -20, -40], max: [20, 20, 0] };
const read = (body: string, options = {}): NcPayload => parseForView('a.nc', new TextEncoder().encode(`%\nO1\n(T1 D=9. CR=0. - FLAT END MILL)\n(T2 D=16. CR=0. - FLAT END MILL)\n(T3 D=7. CR=0. - FLAT END MILL)\nG21 G90 G17 G54\n${body}M30\n%\n`), options).nc!;
/** 공구 t로 z까지 내려가 두 점 사이를 간다 */
const cut = (t: number, z: number, x0: number, y0: number, x1 = x0, y1 = y0): string => `T${t} M6\nG0 X${x0} Y${y0} Z100\nZ2\nG1 Z${z} F200\nX${x1} Y${y1}\nG0 Z100\n`;
/** 기울인 평면(원점과 오일러 각)에 공구를 맞추고 깎는다 */
const plane = (at: string, euler: string, body: string): string => `G68.2 ${at} ${euler}\nG53.1\n${body}G69\nG0 A0 B0 C0\n`;
/** 정육면체의 +X · −X면(면의 X = 화면의 Y(−X면은 거꾸로), 면의 Y = 화면의 Z)과, +X 윗모서리의 45도 */
const right = (body: string): string => plane('X20 Y0 Z-20', 'I90 J90 K0', body);
const left = (body: string): string => plane('X-20 Y0 Z-20', 'I-90 J90 K0', body);
const slant = (body: string): string => plane('X20 Y0 Z0', 'I90 J45 K0', body);

const TOOLS = [9, 16, 7].map((diameter, k) => ({ number: k + 1, tool: { kind: 'flat', diameter, corner: 0, angle: 118 } as SimTool }));
const NONE: SimTool = { kind: 'flat', diameter: 1, corner: 0, angle: 118 };
const movesOf = ({ moves: m, arcs }: NcPayload) => ({ count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: arcs.center, arcPlane: arcs.plane, arcSweep: arcs.sweep });

function joined(nc: NcPayload, cell = 1, tools = TOOLS, load?: LoadInput): WholeResult {
  const plan = wholePlan(nc, faceRows(nc.moves, nc.faces!).rows)!;
  const it = wholeMesh({ ...(load ? { load } : {}), moves: movesOf(nc), faces: nc.faces!, ids: plan.rows.map((r) => r.id), box: BOX, cell, tools, defaultTool: NONE });
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}
/** 꼭짓점 아홉 수씩(화면의 좌표) */
const triangles = (r: WholeResult): number[][] =>
  r.parts.flatMap(({ positions: p, indices: t }) => Array.from({ length: t.length / 3 }, (_, k) => [0, 1, 2].flatMap((e) => [0, 1, 2].map((c) => p[t[k * 3 + e]! * 3 + c]! + r.origin[c]!))));
const volume = (t: number[][]): number => t.reduce((s, [ax, ay, az, bx, by, bz, cx, cy, cz]) => s + (ax! * (by! * cz! - bz! * cy!) + ay! * (bz! * cx! - bx! * cz!) + az! * (bx! * cy! - by! * cx!)) / 6, 0);
/** 짝이 맞지 않는 모서리의 수 */
function open(t: number[][]): number {
  const edges = new Map<string, number>();
  for (const v of t)
    for (let e = 0; e < 3; e++) {
      const [a, b] = [v.slice(e * 3, e * 3 + 3), v.slice(((e + 1) % 3) * 3, ((e + 1) % 3) * 3 + 3)].map((p) => p.map((x) => Math.round(x * 1e5)).join());
      const [key, way] = a! < b! ? [`${a} ${b}`, 1] : [`${b} ${a}`, -1];
      edges.set(key, (edges.get(key) ?? 0) + way);
    }
  return [...edges.values()].filter((n) => n).length;
}
/** 점에서 +Z로 쏜 빛이 지난 겉면의 방향의 합: 안이면 1 */
const winding = (t: number[][], [x, y, z]: number[]): number =>
  t.reduce((n, [ax, ay, az, bx, by, bz, cx, cy, cz]) => {
    const area = (bx! - ax!) * (cy! - ay!) - (by! - ay!) * (cx! - ax!);
    if (!area) return n;
    const a = ((bx! - x!) * (cy! - y!) - (by! - y!) * (cx! - x!)) / area;
    const b = ((cx! - x!) * (ay! - y!) - (cy! - y!) * (ax! - x!)) / area;
    return a < 0 || b < 0 || a + b > 1 || a * az! + b * bz! + (1 - a - b) * cz! <= z! ? n : n + Math.sign(area);
  }, 0);

describe('면마다 남은 것을 겹친다', () => {
  const ALL = 40 ** 3;
  /** 위에서 폭 9 · 깊이 30으로 판 홈과, +X면에서 폭 9 · 깊이 30으로 판 홈(둘 다 Y를 따라 온 길이) */
  const top = cut(1, -30, 0, -40, 0, 40);
  const side = right(cut(1, -30, -40, 0, 40, 0));
  // 끝의 수 = 부피가 어긋나도 되는 만큼. 벽이 겹치면 두 비스듬한 벽 가운데 더 깎인 쪽이 남으므로 칸의 몫이 상쇄되지 않는다
  it.each<[string, string, number, number]>([
    ['두 면의 홈이 따로', cut(1, -10, -40, 0, 40, 0) + right(cut(1, -8, -40, 0, 40, 0)), 9 * 10 * 40 + 9 * 8 * 40, 0.1],
    ['두 면의 홈이 만남: 겹친 데는 한 번만', top + side, 2 * 9 * 30 * 40 - 9 * 9 * 40, 300],
    ['차례를 바꿔도 같음', side + top, 2 * 9 * 30 * 40 - 9 * 9 * 40, 300],
    ['45도로 깎은 모서리: 비탈이 그대로', left(cut(1, -8, -40, 0, 40, 0)) + slant(cut(2, -5, -40, 0, 40, 0)), 9 * 8 * 40 + 25 * 40, 0.1],
    ['마주 본 두 면이 가운데에서 꼭 만나면 막이 없음', right(cut(1, -20, -40, 0, 40, 0)) + left(cut(1, -20, -40, 0, 40, 0)), 9 * 40 * 40, 0.1],
    ['마주 본 두 면이 지나쳐 뚫림', right(cut(1, -26, -40, 0, 40, 0)) + left(cut(1, -22, -40, 0, 40, 0)), 9 * 40 * 40, 300],
  ])('%s', (_, body, gone, off) => {
    const t = triangles(joined(read(body)));
    expect([Math.abs(volume(t) - (ALL - gone)) < off, open(t)], `${volume(t)} / ${ALL - gone}`).toEqual([true, 0]);
  });

  it('면의 차례와 상관없이 같은 모양이다', () => {
    const [a, b] = [top + side + slant(cut(3, -9, 3, 1)), slant(cut(3, -9, 3, 1)) + side + top].map((body) => volume(triangles(joined(read(body)))));
    expect(a).toBeCloseTo(b!, 6);
  });

  it('만나는 구멍 셋과 비스듬한 구멍: 점마다 안팎이 식과 같다', () => {
    const t = triangles(joined(read(cut(3, -28, 2, 1) + right(cut(3, -25, 1, 3)) + slant(cut(3, -30, -9, 0)))));
    const s = Math.SQRT1_2;
    const solid = ([x, y, z]: number[]): boolean =>
      !(z! > -28 && Math.hypot(x! - 2, y! - 1) < 3.5) && !(x! > -5 && Math.hypot(y! - 1, z! + 17) < 3.5) && !((x! - 20 + z!) * s > -30 && Math.hypot(y! + 9, (z! - x! + 20) * s) < 3.5);
    let [hits, near] = [0, 0];
    const bad: number[][] = [];
    for (let k = 1; k <= 400; k++) {
      const p = [-19.9 + 39.8 * ((k * 0.8191725134) % 1), -19.9 + 39.8 * ((k * 0.6710436067) % 1), -39.9 + 39.8 * ((k * 0.5497004779) % 1)];
      const want = solid(p);
      // 벽에서 두 칸 안은 어림이다
      if ([0, 1, 2].some((a) => [-2, 2].some((d) => solid(p.map((v, c) => (c === a ? v + d : v))) !== want))) near++;
      else if (winding(t, p) === (want ? 1 : 0)) hits += want ? 0 : 1;
      else bad.push(p);
    }
    expect([bad, near < 150, open(t)]).toEqual([[], true, 0]);
    expect(hits).toBeGreaterThan(3);
  });

  it('깎이지 않은 겉면은 따로 준다: 합친 그물의 첫째는 소재의 것이고, 나머지는 합친 차례의 면이 깎은 데다', () => {
    const r = joined(read(top + side));
    expect(r.parts.map((p) => [p.of, p.indices.length > 0])).toEqual([[-1, true], [0, true], [1, true]]);
    expect([r.cell, r.origin]).toEqual([1, [0, 0, -20]]);
  });

  it('가파른 벽의 법선은 벽이 보는 쪽이다(둥근 벽이 칸 계단으로 얼룩지지 않게). 평평한 데는 0이라 면 법선으로 칠한다', () => {
    const { normals: n, positions: p, indices: t } = joined(read(cut(1, -30, 0, 0) + right(cut(1, -8, -40, 0, 40, 0)))).parts[1]!;
    const off: number[] = [];
    let lit = 0;
    for (let k = 0; k < t.length; k += 3) {
      const [a, b, c] = [t[k]! * 3, t[k + 1]! * 3, t[k + 2]! * 3];
      const v = [n[a]! / 32767, n[a + 1]! / 32767, n[a + 2]! / 32767] as const;
      if (!v.some((x) => x)) continue;
      lit++;
      // 반지름 4.5인 구멍(가운데 0, 0)의 벽: 삼각형의 가운데에서 가운데 쪽을 본다. 한 칸 계단의 면 법선은 45도까지 틀어진다
      const [x, y] = [(p[a]! + p[b]! + p[c]!) / 3, (p[a + 1]! + p[b + 1]! + p[c + 1]!) / 3];
      const inward = -(v[0] * x + v[1] * y) / Math.hypot(x, y);
      if (Math.abs(Math.hypot(...v) - 1) > 1e-3 || inward < 0.95) off.push(inward);
    }
    expect([off, lit > 40]).toEqual([[], true]);
  });
});

/**
 * 611차: 급속 · 자루 · 홀더가 닿는지는 그때까지 모든 면에서 깎인 소재로 본다(src/sim/flesh.ts). 답은 홈의 자리에서 바로 나온다:
 * 윗면에서 폭 16 · 깊이 24로 X를 따라 온 길이를 판 홈은 Y −8 ~ 8, Z −24 ~ 0이고, +X면의 좌표에서는 X −8 ~ 8, Y −4 ~ 20이다
 */
describe('그때까지 모든 면에서 깎인 소재에 닿는가', () => {
  const trench = cut(2, -24, -40, 0, 40, 0);
  /** +X면에서 공구 t로 (x, y)의 z까지 급속으로 들어갔다 나온다. 면마다 깎는 이동이 있어야 목록에 든다 — 허공을 한 번 지난다 */
  const poke = (y: number, z = -30, x = 0, t = 3): string => right(`T${t} M6\nG0 X${x} Y${y} Z100\nZ${z}\nZ100\nG1 X${x + 1} F200\n`);
  const deep = (r: Pick<WholeResult, 'events' | 'hits'>): number[][] => [[...r.events.depth], [...r.hits.depth]].map((l) => l.map((v) => Math.round(v)));

  it.each<[string, string, number[]]>([
    ['앞서 판 홈 안만 지나면 닿지 않는다', trench + poke(8), []],
    ['같은 급속도 홈을 파기 앞이면 닿는다', poke(8) + trench + poke(8), [30]],
    ['홈의 바닥 아래까지 걸치면 닿는다', trench + poke(-4), [30]],
    ['홈 옆의 벽에 걸치면 닿는다', trench + poke(8, -30, 8), [30]],
    ['벽에 꼭 맞닿으면 닿지 않는다', trench + poke(8, -30, 4.5), []],
    ['홈을 가로질러 건너편 벽까지', left(cut(1, -6, 0, -14)) + trench + poke(8, -30) + poke(-14, -36), [36]],
    ['건너편에서 반만 뚫은 구멍: 깊이는 남은 살의 가장 높은 데(겉면)에서 잰다', right(cut(1, -20, 0, 0)) + left('T3 M6\nG0 X0 Y0 Z100\nZ-25\nZ100\nG1 X1 F200\n'), [25]],
    ['건너편에서 먼저 다 뚫었으면 닿지 않는다', right(cut(1, -41, 0, 0)) + left('T3 M6\nG0 X0 Y0 Z100\nZ-25\nZ100\nG1 X1 F200\n'), []],
    ['비스듬한 면에서: 모따기한 데는 지나고 그 안쪽은 닿는다', slant(cut(2, -6, -40, 0, 40, 0)) + ['21', '9'].map((x) => `T1 M6\nG0 X${x} Y-40 Z50\nZ-3\nY40\nZ50\nG1 Y41 F200\n`).join(''), [3]],
  ])('급속: %s', (_, body, want) => {
    expect(deep(joined(read(body)))).toEqual([want, []]);
  });

  it('자루와 홀더도 같다: 다른 면이 먼저 비웠으면 닿지 않고, 뒤에 비울 데는 아직 살이라 닿는다. 닿은 자리는 화면의 좌표다', () => {
    // 지름 7에 날 10, 자루 지름 13 · 홀더는 25 위에서 지름 15
    const tools = TOOLS.map((t) => (t.number === 3 ? { ...t, tool: { ...t.tool, fluteLen: 10, shankDia: 13, holderAt: 25, holderDia: 15 } } : t));
    const drill = right(cut(3, -30, 0, 8));
    const [first, last] = [joined(read(trench + drill), 1, tools), joined(read(drill + trench), 1, tools)];
    expect([deep(first), deep(last)]).toEqual([[[], []], [[], [20, 5]]]);
    // 자루가 처음 닿은 데는 +X의 겉면(X = 20)이고, 구멍의 가운데(Y 0, Z -12)에서 자루의 반지름 안이다
    const [x, y, z] = last.hits.at;
    expect([Math.abs(x! - 20) < 1e-6, Math.hypot(y!, z! + 12) < 6.5]).toEqual([true, true]);
  });

  it('면 하나를 보는 워커도 같은 답이다. 되감았다 다시 깎아도, 다른 면을 볼 까닭이 없는 프로그램에서도 그대로다', () => {
    const events = (body: string, joinedToo: boolean): number[][] => {
      const nc = read(body);
      const row = faceRows(nc.moves, nc.faces!).rows.find((r) => r.id === 1)!;
      const moves = { ...movesOf(nc), flags: faceMoves(nc.moves, nc.faces!, 1).flags, back: faceBack(row.face)! };
      const queue: (() => void)[] = [];
      let last: SimUpdate | null = null;
      const worker = new SimRunner((m) => void (m.type === 'update' && (last = m)), (run) => void queue.push(run), 0);
      const drain = (): number[] => {
        while (queue.length) queue.shift()!();
        return last!.events.map((e) => Math.round(e.depth));
      };
      const { count } = nc.moves;
      const others = { faces: nc.faces!, ids: [0], flags: nc.moves.flags, box: BOX, cell: 1.3, clip: true, first: firstCut(nc.moves, nc.faces!, (id) => id === 0) };
      worker.handle({ type: 'init', gen: 1, moves, grid: gridFor({ min: [-20, -20, -40], max: [20, 20, 0] }, 40), tools: TOOLS, defaultTool: NONE, mode: 'depth', rapidTol: 0.01, checkpointBytes: 1e6, target: { move: count, frac: 0 }, ...(joinedToo ? { others } : {}) });
      return [drain(), ...[0.5, 0.1, 1].map((at) => (worker.handle({ type: 'target', gen: 1, target: { move: Math.floor(count * at), frac: 0 } }), drain()))];
    };
    const body = poke(8) + trench + poke(8, -36) + poke(-4, -38);
    expect(events(body, true)).toEqual([[30, 38], [30], [30], [30, 38]].map((l, k) => (k === 2 ? expect.any(Array) : l)));
    // 다른 면을 넘기지 않으면 앞서 판 홈에도 살이 남은 것으로 본다
    expect(events(body, false)[0]).toEqual([30, 6, 38]);
  });
});

/** 612차: 한 점이 세 겉면에서 저마다 조금 다르게 셈해지면 그 둘레에 실틈이 남는다. 모서리는 32비트 그대로 견준다 */
describe('이음매를 맞춘 그물은 늘 닫혀 있다', () => {
  const Q = 2 ** -18;
  /** 한 변 2인 정육면체의 여섯 겉면을 두 조각으로. near = 귀 (1, 1, 1)을 겉면마다 이만큼(격자로) 다르게, cut = 모서리에 마디를 하나 더 둔 겉면 */
  const cube = (near: number[][], cut: boolean): SeamPart[] => {
    const parts = [0, 1].map(() => ({ p: [] as number[], n: 0 }));
    [0, 1, 2].forEach((k) =>
      [1, -1].forEach((s, side) => {
        const at = (a: number, b: number): number[] => {
          const v = [0, 0, 0];
          v[k] = s;
          v[(k + 1) % 3] = s * a;
          v[(k + 2) % 3] = b;
          return v.every((x) => x === 1) ? v.map((x, e) => x + near[k]![e]! * Q) : v;
        };
        const ring = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
        // 위로 가는 모서리의 가운데에 마디가 있는 겉면과 없는 겉면이 만난다
        if (cut && !k) ring.splice(2, 0, ring[1]!.map((x, e) => (x + ring[2]![e]!) / 2));
        for (let e = 2; e < ring.length; e++) parts[side]!.p.push(...ring[0]!, ...ring[e - 1]!, ...ring[e]!);
      }),
    );
    return parts.map(({ p }) => ({ positions: Float32Array.from(p), normals: new Int16Array(p.length), indices: Uint32Array.from({ length: p.length / 3 }, (_, k) => k), rim: Uint32Array.from({ length: p.length / 9 }, (_, k) => k * 8 + 7) }));
  };
  it.each<[string, number[][], boolean]>([
    ['꼭 맞는 귀, 마디 하나가 더 있는 모서리', [[0, 0, 0], [0, 0, 0], [0, 0, 0]], true],
    ['귀가 격자 셋만큼 어긋남', [[0, 0, 0], [3, 0, 0], [3, 0, -3]], false],
    ['한 점으로 보기에는 먼 귀(남은 고리를 메운다)', [[0, 0, 0], [40, 0, 0], [0, 40, -40]], true],
  ])('%s', (_, near, cut) => {
    const parts = cube(near, cut);
    stitch(parts, 0.5, 3 * Q);
    const edges = new Map<string, [number, number]>();
    let six = 0;
    for (const { positions: p, indices: t } of parts)
      for (let k = 0; k < t.length; k += 3) {
        const v = [0, 1, 2].map((e) => [...p.subarray(t[k + e]! * 3, t[k + e]! * 3 + 3)]);
        const [a, b, c] = v as [number[], number[], number[]];
        six += a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) + a[1]! * (b[2]! * c[0]! - b[0]! * c[2]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!);
        v.forEach((x, e) => {
          const [i, j] = [x.join(), v[(e + 1) % 3]!.join()];
          const was = edges.get(i < j ? `${i} ${j}` : `${j} ${i}`) ?? [0, 0];
          edges.set(i < j ? `${i} ${j}` : `${j} ${i}`, [was[0] + (i < j ? 1 : -1), was[1] + 1]);
        });
      }
    expect([[...edges.values()].filter(([way, used]) => way || used !== 2), Math.abs(six / 6 - 8) < 1e-3]).toEqual([[], true]);
  });
});

/**
 * 612차: 한꺼번에 깎는 양도 그때까지 모든 면에서 깎인 소재로 잰다(src/sim/load.ts · flesh.ts left). 답은 곱셈이다. 공구마다 가공이 하나라 공구의 부피가 그 가공의 부피다.
 * +X면의 좌표에서 X는 화면의 Y, Y는 화면의 Z + 20이다
 */
describe('한꺼번에 깎는 양을 그때까지 모든 면에서 깎인 소재로 잰다', () => {
  const input = (nc: NcPayload): LoadInput => ({ speed: cutSpeeds(nc.moves, nc.arcs, nc.timeline), marks: Float64Array.from({ length: 11 }, (_, k) => (nc.moves.count * k) / 10), stages: cutStages(nc.moves, nc.breaks?.at) });
  const ALL = 40 ** 3;
  // 벽이 칸의 가운데를 지나게 반 칸 옆으로
  const trench = cut(2, -24, -40, 0.5, 40, 0.5);
  const disc = Math.PI * 3.5 ** 2;
  /** 공구마다 [부피, 가장 깊은 절입] */
  const table = (l: SimLoad): Record<number, [number, number]> => Object.fromEntries(l.tools.map((t) => [t.tool, [(t.side?.volume ?? 0) + (t.down?.volume ?? 0), Math.max(t.side?.depth?.value ?? 0, t.down?.depth?.value ?? 0)]]));
  const near = (got: [number, number] | undefined, [volume, depth]: [number, number]): boolean => Math.abs((got?.[0] ?? 0) - volume) < 60 + 0.07 * volume && Math.abs((got?.[1] ?? 0) - depth) < 0.3;

  it.each<[string, string, Record<number, [number, number]>]>([
    ['앞서 판 홈 안만 지나면 깎는 것이 없다', trench + right(cut(3, -41, 0, 0)), { 2: [16 * 24 * 40, 24], 3: [0, 0] }],
    ['홈의 바닥에 반만 걸치면 반', trench + right(cut(3, -41, 0, -4)), { 2: [16 * 24 * 40, 24], 3: [(disc / 2) * 40, 40] }],
    ['차례를 바꾸면 구멍이 온 살을 깎고 홈이 그만큼 덜 깎는다', right(cut(3, -41, 0, 0)) + trench, { 2: [16 * 24 * 40 - disc * 40, 24], 3: [disc * 40, 40] }],
    ['마주 보고 뚫으면 뒤의 것은 남은 만큼만', left(cut(1, -25, 0, 0)) + right(cut(3, -25, 0, 0)), { 1: [Math.PI * 4.5 ** 2 * 25, 25], 3: [disc * 15, 15] }],
    ['다른 면이 끝낸 벽을 꼭 맞게 지나면 절입이 없다', trench + right(cut(1, -41, 4, 5, 4, 14)), { 2: [16 * 24 * 40, 24], 1: [0, 0] }],
  ])('%s', (_, body, want) => {
    const nc = read(body);
    const r = joined(nc, 1, TOOLS, input(nc));
    const got = table(r.load!);
    const bad = Object.entries(want).filter(([t, w]) => !near(got[Number(t)], w));
    // 면마다 잰 것을 더하면 합친 모양에서 없어진 부피다
    expect([bad, Math.abs(r.load!.volume - (ALL - volume(triangles(r)))) < 0.01 * ALL], JSON.stringify(got)).toEqual([[], true]);
  });

  /** 윗면에서 X 12 ~ 20의 살을 두께 1.5만 남기고 Y 8쯤까지 걷어 낸 뒤, +X면에서 그 자리를 깊이 8로 지난다: 남은 데(Y 8 ~ 20)에서만 온 두께를 깎는다 */
  const step = cut(2, -11, 16, -40, 16, 0) + right(cut(1, -8, -40, 12, 40, 12));
  const rows = (l: SimLoad): unknown[] => l.spots.flat().map((s) => [s.tool, s.depth, s.times > 4 && s.times < 8, s.at[1] > 8, Math.round(s.at[2])]);

  it('다른 면이 걷어 내지 않은 데서만 많이 깎는 곳이라 하고, 모든 면의 가공을 한 표와 한 그림에 모은다', () => {
    const nc = read(step);
    const { load } = joined(nc, 1, TOOLS, input(nc));
    expect(rows(load!)).toEqual([[1, 8, true, true, -8]]);
    expect(load!.tools.map((t) => t.tool)).toEqual([2, 1]);
    // 그림의 칸은 재생 차례라 윗면의 것이 앞, +X면의 것이 뒤에 있다
    const on = [...load!.graph].flatMap((v, k) => (v > 0 ? [k] : []));
    expect([on.length >= 2, on[0]! < 5, on.at(-1)! >= 5]).toEqual([true, true, true]);
  });

  it('613차: 한 공구를 여러 면에서 쓰면 면마다의 부피와 절입을 따로 낸다. 이송을 모르는 것도 그 면의 것이다', () => {
    // 폭 9의 홈: 윗면에서 깊이 4, +X면에서 깊이 12, 다시 윗면에서 깊이 6. 드릴 자리는 +X면에만
    const slot = (z: number, y: number): string => cut(1, z, -40, y, 40, y);
    const body = slot(-4, 10) + right(slot(-12, -12) + cut(1, -5, 0, 10)) + slot(-6, -10);
    for (const blind of [false, true]) {
      const nc = read(blind ? body.replaceAll(' F200', '') : body);
      const { load } = joined(nc, 1, TOOLS, input(nc));
      const { side, down } = load!.tools[0]!;
      const all = (side!.kinds ?? [side!]).flatMap((k) => k.faces!);
      const by = new Map<number, { volume: number; depth: number; first: number }>();
      for (const f of all) {
        const id = faceAt(nc.faces!, f.move);
        const was = by.get(id) ?? { volume: 0, depth: 0, first: f.move };
        by.set(id, { volume: was.volume + f.volume, depth: Math.max(was.depth, f.depth?.value ?? 0), first: Math.min(was.first, f.move) });
      }
      const [up, wall] = [by.get(0)!, by.get(1)!];
      const near = (v: number, want: number): boolean => Math.abs(v - want) < 0.04 * want;
      expect([by.size, near(up.volume, 9 * 40 * (4 + 6)), near(wall.volume, 9 * 40 * 12), Math.abs(up.depth - 6) < 0.2, Math.abs(wall.depth - 12) < 0.2, up.first < wall.first], `${blind} ${JSON.stringify([...by])}`).toEqual([2, true, true, true, true, true]);
      expect(Math.abs(all.reduce((n, f) => n + f.volume, 0) - side!.volume)).toBeLessThan(1);
      const drilled = (down!.kinds ?? [down!]).flatMap((k) => k.faces!);
      expect([drilled.map((f) => faceAt(nc.faces!, f.move)), Math.abs(drilled[0]!.volume - Math.PI * 4.5 ** 2 * 5) < 35, drilled[0]!.usual === null]).toEqual([[1], true, blind]);
    }
  });

  it('면 하나를 보는 워커도 같은 답이다(되감았다 가도). 다른 면을 넘기지 않으면 온 살을 깎는 것으로 센다', () => {
    const nc = read(step);
    const row = faceRows(nc.moves, nc.faces!).rows.find((r) => r.id === 1)!;
    const { count } = nc.moves;
    const run = (known: boolean, stops: number[]): SimLoad => {
      const queue: (() => void)[] = [];
      let load: SimLoad | null = null;
      const worker = new SimRunner((m) => void (m.type === 'update' && m.load && (load = m.load)), (go) => void queue.push(go), 0);
      const others = { faces: nc.faces!, ids: [0], flags: nc.moves.flags, box: BOX, cell: 1.3, clip: true, first: firstCut(nc.moves, nc.faces!, (id) => id === 0) };
      worker.handle({ type: 'init', gen: 1, moves: { ...movesOf(nc), flags: faceMoves(nc.moves, nc.faces!, 1).flags, back: faceBack(row.face)! }, grid: gridFor(BOX, 40), tools: TOOLS, defaultTool: NONE, mode: 'depth', rapidTol: 0.01, checkpointBytes: 1e6, target: { move: Math.floor(count * stops[0]!), frac: 0 }, load: input(nc), ...(known ? { others } : {}) });
      for (const at of stops) {
        worker.handle({ type: 'target', gen: 1, target: { move: Math.floor(count * at), frac: 0 } });
        while (queue.length) queue.shift()!();
      }
      return load!;
    };
    const [direct, back, alone] = [run(true, [1]), run(true, [0.8, 0.2, 1]), run(false, [1])];
    expect(rows(direct)).toEqual([[1, 8, true, true, -8]]);
    expect(back).toEqual(direct);
    // 폭 9 · 깊이 8의 홈에서 윗면이 걷어 낸 것(높이 7.5, 둥근 끝까지 Y 27.65)을 뺀 것
    expect([near(table(direct)[1], [9 * 8 * 40 - 7.5 * 8 * 27.65, 8]), near(table(alone)[1], [9 * 8 * 40, 8]), rows(alone)], JSON.stringify([table(direct), table(alone)])).toEqual([true, true, []]);
  });
});

describe('합칠 면을 고른다', () => {
  const pocket = cut(1, -3, 0, 0, 10, 0);
  const plan = (body: string, options = {}): (number[] | null)[] => {
    const nc = read(body, options);
    const p = wholePlan(nc, faceRows(nc.moves, nc.faces ?? { move: Int32Array.of(0), face: Int32Array.of(0), list: [{ dir: [0, 0, 1], wcs: -1, top: 0 }] }).rows);
    return p ? [p.rows, p.turned, p.apart].map((l) => l.map((r) => r.cuts)) : [null];
  };
  it('회전축만 돌린 면은 빼고, 「회전축 감기」를 켜면 넣는다. 좌표계가 다른 면은 뺀다. 자리를 아는 면이 하나뿐이면 합치지 않는다', () => {
    const turned = `G0 B90\n${pocket}G0 B0\n`;
    expect(plan(pocket + right(pocket) + turned)).toEqual([[2, 2], [2], []]);
    expect(plan(pocket + right(pocket) + turned, { rotary: true })).toEqual([[2, 2, 2], [], []]);
    expect(plan(`${pocket}${right(pocket)}G55\n${left(pocket)}`)).toEqual([[2, 2], [], [2]]);
    expect(plan(pocket + turned)).toEqual([null]);
    expect(plan(`${right(pocket)}G55\n${left(pocket)}`)).toEqual([null]);
  });

  it('소재 상자: 옆에서 깎는 쪽은 그 면의 원점까지, 나머지는 절삭 범위에서 정한다', () => {
    const of = (body: string): number[] => {
      const nc = read(body);
      const b = wholeStock(nc, wholePlan(nc, faceRows(nc.moves, nc.faces!).rows)!, 4.5)!;
      return [...b.min, ...b.max].map((v) => Math.round(v * 1e3) / 1e3);
    };
    // 깎는 면이 없는 쪽은 반지름 4.5 + 여유 2, 바닥은 깊이의 1/4(5)만큼 아래, 윗면은 원점
    expect(of(cut(1, -3, -10, 0, 10, 0) + right(cut(1, -3, -10, 0, 10, 0)))).toEqual([-16.5, -16.5, -25, 20, 16.5, 0]);
    expect(of(right(cut(1, -3, -10, 0, 10, 0)) + left(cut(1, -3, -10, 0, 10, 0)))).toEqual([-20, -16.5, -25, 20, 16.5, 0]);
  });
});
