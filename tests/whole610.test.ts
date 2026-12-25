/**
 * 610차: 여러 면에서 깎은 모양을 한 덩어리로(src/sim/whole.ts · src/app/whole.ts).
 *
 * 소재는 40 × 40 × 40 정육면체(X · Y −20 ~ 20, Z −40 ~ 0)이고 칸은 1이다. 높이 지도의 벽은 한 칸 안에서 비스듬하므로, 홈의 벽을 칸의 가운데(±4.5)에 두어 부피가 손셈과 꼭 같게 한다.
 * 부피의 답은 깎은 네모의 곱셈이고, 안팎의 답은 홈과 구멍의 식이다(앱의 높이 지도를 답으로 쓰지 않는다). 무작위 견줌은 README 개발 610차 문단에 적었다(저장소 밖).
 */
import { describe, expect, it } from 'vitest';
import { wholePlan, wholeStock } from '../src/app/whole';
import { parseForView } from '../src/app/payload';
import type { NcPayload } from '../src/app/protocol';
import { faceRows } from '../src/sim/face';
import type { SimBox } from '../src/sim/setup';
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

function joined(nc: NcPayload, cell = 1): WholeResult {
  const plan = wholePlan(nc, faceRows(nc.moves, nc.faces!).rows)!;
  const { moves: m, arcs } = nc;
  const it = wholeMesh({
    moves: { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: arcs.center, arcPlane: arcs.plane, arcSweep: arcs.sweep },
    faces: nc.faces!,
    ids: plan.rows.map((r) => r.id),
    box: BOX,
    cell,
    tools: [9, 16, 7].map((diameter, k) => ({ number: k + 1, tool: { kind: 'flat', diameter, corner: 0, angle: 118 } })),
    defaultTool: { kind: 'flat', diameter: 1, corner: 0, angle: 118 },
  });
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
