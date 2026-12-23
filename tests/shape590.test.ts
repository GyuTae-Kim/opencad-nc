/**
 * 590차: 깎은 모양 견주기의 셈(src/sim/shape.ts)과 준비(src/app/shape-setup.ts).
 * 손으로 부피를 셀 수 있는 작은 프로그램과, 같은 모양을 다르게 깎은 짝 · 작은 곳 하나만 다르게 깎은 짝(두 방향)을 본다. 격자는 긴 변 40칸 · 20칸.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { plainText } from '../src/app/filetext';
import { shapeSetup, type ShapeDoc, type ShapeOptions, type ShapeReady } from '../src/app/shape-setup';
import { HeightGrid, gridFor } from '../src/sim/grid';
import { chainNcFiles } from '../src/index';
import { compareShapes, lowAt, type ShapeResult } from '../src/sim/shape';
import { prepareTool } from '../src/sim/tool';

/** 글 하나, 또는 차례로 이을 프로그램 여럿 */
type Text = string | string[];
const bytesOf = (t: Text): Uint8Array => (typeof t === 'string' ? new TextEncoder().encode(t) : chainNcFiles(t.map((x, k) => [{ name: `OP${k + 1}0.nc`, bytes: new TextEncoder().encode(x) }])));
const read = (text: Text, name: string): ShapeDoc => {
  const r = parseForView(name, bytesOf(text), { turns: true, part: true });
  return { nc: r.nc ?? null, mpr: r.mpr ?? null, scene: r.scene } as ShapeDoc;
};
const setup = (a: Text, b: Text, o: Partial<ShapeOptions> & { names?: [string, string] } = {}): ShapeReady | string => {
  const { names = ['a.nc', 'b.nc'], ...rest } = o;
  const s = shapeSetup(read(a, names[0]), read(b, names[1]), { tools: {}, stock: () => null, wcs: (v) => `G${54 + v}`, phone: false, cells: 40, ...rest });
  return 'input' in s ? s : plainText(s);
};
interface Got extends ShapeResult {
  doubts: string[];
  notes: string[];
  ready: ShapeReady;
}
function compare(a: Text, b: Text, o: Parameters<typeof setup>[2] = {}): Got {
  const ready = setup(a, b, o);
  if (typeof ready === 'string') throw new Error(ready);
  const g = compareShapes(ready.input);
  for (;;) {
    const r = g.next();
    if (r.done) return { ...r.value.result, ready, doubts: ready.doubts.filter((x) => !(x.soft && r.value.result.identical)).map((x) => plainText(x.text)), notes: ready.notes.map(plainText) };
  }
}

const HEAD = '%\nO1\n(T1 D=10. CR=0. - FLAT END MILL)\n(T2 D=6. - DRILL)\nG21 G90 G17 G54\n';
/** 소재의 크기를 정하는 둘레 */
const EDGE = 'T1 M6\nG0 X0 Y0\nZ5\nG1 Z-1 F100\nG1 X100\nG1 Y80\nG1 X0\nG1 Y0\nG0 Z5\n';
/** 20~40 사각 안을 도는 포켓(지름 10 → 30 × 30, 모서리 반지름 5) */
const pocket = (z: number, back = false): string => {
  const p = [[20, 20], [40, 20], [40, 26], [20, 26], [20, 33], [40, 33], [40, 40], [20, 40], [20, 20], [40, 20], [40, 40]];
  if (back) p.reverse();
  return `T1 M6\nG0 X${p[0]![0]} Y${p[0]![1]}\nG0 Z5\nG1 Z${z} F100\n${p.slice(1).map(([x, y]) => `G1 X${x} Y${y}\n`).join('')}G0 Z5\n`;
};
const holes = (at: number[][]): string => `T2 M6\n${at.map(([x, y]) => `G0 X${x} Y${y}\nG0 Z2\nG1 Z-5\nG0 Z5\n`).join('')}`;
const slot = (d: number, to = 80, rapid = 5): string => `${HEAD.replace('D=10.', `D=${d}.`)}T1 M6\nG0 X20 Y40\nZ${rapid}\nG1 Z-3 F100\nG1 X${to}\nG0 Z${rapid}\n`;
const inches = (t: string): string => t.replace('G21', 'G20').replace('D=10.', 'D=.3937').replace('D=6.', 'D=.2362').replace(/([XYZIJ])(-?[\d.]+)/g, (_, a: string, v: string) => `${a}${(Number(v) / 25.4).toFixed(4)}`);

describe('손으로 센 부피 · 깊이 · 자리', () => {
  const base = HEAD + EDGE + pocket(-2);
  it('포켓을 0.2 더 깊게', () => {
    const r = compare(base, HEAD + EDGE + pocket(-2.2));
    const want = (900 - (100 - 25 * Math.PI)) * 0.2;
    expect(r.places).toHaveLength(1);
    expect(r.less).toBe(0);
    expect(Math.abs(r.more / want - 1)).toBeLessThan(0.01);
    const [p] = r.places;
    expect(p!.depth).toBeCloseTo(0.2, 5);
    expect(p!.at.slice(2)).toEqual([expect.closeTo(-2, 5), expect.closeTo(-2.2, 5)]);
    // 포켓(15~45) 안
    expect(p!.at.slice(0, 2).every((v) => v > 15 && v < 45)).toBe(true);
    expect([...p!.min, ...p!.max].map((v) => Math.round(v))).toEqual([15, 15, 45, 45]);
    expect(p!.thin).toBe(false);
    expect(r.doubts).toEqual([]);
  });
  it('구멍 하나 빠짐', () => {
    const at = [[50, 20], [60, 20], [70, 20], [80, 60]];
    const r = compare(HEAD + EDGE + holes(at), HEAD + EDGE + holes(at.slice(0, 3)));
    // 지름 6, 날 끝 118°: 깊이 5의 원기둥에서 끝의 둘레를 뺀 것
    const cone = 3 / Math.tan((59 * Math.PI) / 180);
    const want = Math.PI * 9 * (5 - cone) + (Math.PI * 9 * cone) / 3;
    expect(r.places).toHaveLength(1);
    expect(r.more).toBe(0);
    expect(Math.abs(r.less / want - 1)).toBeLessThan(0.02);
    expect(r.places[0]!.at.map((v) => Math.round(v * 1e3) / 1e3)).toEqual([80, 60, -5, 0]);
  });
  it('공구 지름만 다름(10 → 12)', () => {
    const r = compare(slot(10), slot(12));
    const want = 3 * (60 * 2 + Math.PI * (36 - 25));
    expect(r.less).toBe(0);
    expect(Math.abs(r.more / want - 1)).toBeLessThan(0.01);
    expect(r.places).toHaveLength(1);
  });
  it('차례 · 왕복 방향 · 급속 높이만 다르면 이동이 같다고 본다', () => {
    const at = [[50, 20], [60, 20]];
    const pairs = [
      [HEAD + pocket(-2) + EDGE + holes(at), HEAD + holes([...at].reverse()) + EDGE + pocket(-2)],
      [base, HEAD + EDGE + pocket(-2, true)],
      [slot(10), slot(10, 80, 25)],
      [base, base.replace('G54', 'G55')],
    ];
    expect(pairs.map(([a, b]) => compare(a!, b!)).map((r) => [r.identical, r.places.length, r.doubts.length])).toEqual(pairs.map(() => [true, 0, 0]));
    expect(compare(...(pairs[3] as [string, string])).notes).toEqual(['작업 좌표계가 다르지만(G54 → G55) 원점이 같은 자리라고 보고 견줬습니다.']);
  });
  it('원호를 직선으로 나눔: 현의 처짐 0.01은 같고 0.06은 다르다', () => {
    const arc = `${HEAD}T1 M6\nG0 X60 Y40\nZ5\nG1 Z-3 F100\nG2 X60 Y40 I-20 J0\nG0 Z5\n`;
    const chords = (n: number): string => `${HEAD}T1 M6\nG0 X60 Y40\nZ5\nG1 Z-3 F100\n${Array.from({ length: n }, (_, k) => (-2 * Math.PI * (k + 1)) / n).map((t) => `G1 X${(40 + 20 * Math.cos(t)).toFixed(3)} Y${(40 + 20 * Math.sin(t)).toFixed(3)}\n`).join('')}G0 Z5\n`;
    const fine = compare(arc, chords(100));
    expect([fine.identical, fine.places.length]).toEqual([false, 0]);
    // 처짐 20·(1 − cos 4.5°) = 0.0617: 바깥 벽은 덜, 안쪽 벽은 더 깎인다. 벽을 따라 도는 좁은 띠가 저마다 한 자리
    const rough = compare(arc, chords(40));
    expect(rough.places.map((p) => [p.more, p.thin])).toEqual([[false, true], [true, true]]);
    const poly = 20 * 400 * Math.sin(Math.PI / 20);
    const outer = 3 * (Math.PI * 625 - (poly + 40 * 40 * Math.sin(Math.PI / 40) * 5 + 25 * Math.PI));
    const inner = 3 * (Math.PI * 225 - 40 * (20 * Math.cos(Math.PI / 40) - 5) ** 2 * Math.tan(Math.PI / 40));
    expect(Math.abs(rough.less / outer - 1)).toBeLessThan(0.1);
    expect(Math.abs(rough.more / inner - 1)).toBeLessThan(0.1);
  });
  it('허용치(0.0127)의 바로 아래와 위, 큰 소재의 작은 한 곳', () => {
    const deep = [2.011, 2.014].map((z) => compare(base, HEAD + EDGE + pocket(-z)).places.length);
    expect(deep).toEqual([0, 1]);
    // 벽을 0.02 옮김(칸의 1/120)
    const wall = compare(slot(10), slot(10).replace('X80', 'X80.02'));
    expect(wall.places.map((p) => p.thin)).toEqual([true]);
    // 반원 띠의 넓이 10 × 0.02 = 0.2, 깊이 3 → 0.6. 허용치 안쪽인 옆(0.02·cosθ < 0.0127)은 세지 않을 수 있다(그 몫을 빼면 0.45)
    expect(wall.more).toBeGreaterThan(0.42);
    expect(wall.more).toBeLessThan(0.62);
    // 1000 × 800 소재(칸 25)에 지름 1 구멍 하나, 얕게 0.05
    const big = `${HEAD}(T3 D=1. - DRILL)\n${EDGE.replace('X100', 'X1000').replace('Y80', 'Y800')}`;
    const dot = compare(big, `${big}T3 M6\nG0 X512.3 Y307.7\nG0 Z2\nG1 Z-0.05\nG0 Z5\n`);
    expect(dot.places).toHaveLength(1);
    expect(dot.places[0]!.at[0]).toBeCloseTo(512.3, 1);
  });
  it('볼 끝이 조금만 가라앉은 홈을 0.05 늘임: 닿는 반지름(3.913)의 벽을 본다', () => {
    const ball = (x: string): string => `${HEAD.replace('D=10. CR=0. - FLAT', 'D=8. CR=4. - BALL')}T1 M6\nG0 X71.328 Y35.066\nG0 Z2\nG1 Z-3.168 F100\nG1 X43.008 Y46.162\nG1 ${x}\nG0 Z5\n`;
    const r = compare(ball('X47.404 Y44.239'), ball('X47.450 Y44.219'), { stock: () => ({ min: [0, 0, -10], max: [100, 80, 0] }) });
    expect(r.places.length).toBeGreaterThan(0);
  });
});

// ── 두 방향의 무작위: 같은 모양을 다르게 → 「다르다」 0, 작은 곳 하나만 다르게 → 「같다」 0 ──

type P = [number, number, number];
interface Op {
  tool: number;
  path: P[];
  arc?: { cx: number; cy: number; r: number; a0: number; a1: number; z: number };
}
const TOOLS = [
  [10, 0, 'FLAT END MILL'],
  [6, 0, 'FLAT END MILL'],
  [8, 4, 'BALL END MILL'],
  [12, 2, 'BULL NOSE END MILL'],
  [5, 0, 'DRILL'],
  [1, 0, 'FLAT END MILL'],
] as const;
function dice(seed: number): { r: (a: number, b: number) => number; pick: <T>(l: readonly T[]) => T } {
  let s = seed;
  const next = (): number => (s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
  return { r: (a, b) => Number((a + (b - a) * next()).toFixed(3)), pick: (l) => l[Math.floor(next() * l.length) % l.length]! };
}
interface Style {
  inch?: boolean;
  back?: boolean;
  chords?: boolean;
  wcs?: string;
  split?: boolean;
  shuffle?: boolean;
  high?: number;
}
const arcAt = (a: NonNullable<Op['arc']>, f: number): P => [a.cx + a.r * Math.cos(a.a0 + (a.a1 - a.a0) * f), a.cy + a.r * Math.sin(a.a0 + (a.a1 - a.a0) * f), a.z];
function emit(list: Op[], s: Style = {}): string {
  const N = (v: number): string => (s.inch ? (v / 25.4).toFixed(4) : v.toFixed(3));
  const at = (p: P): string => `X${N(p[0])} Y${N(p[1])} Z${N(p[2])}`;
  const up = `G0 Z${N(s.high ?? 10)}\n`;
  let out = `%\nO1\n${TOOLS.map(([d, c, n], i) => `(T${i + 1} D=${N(d)} CR=${N(c)} - ${n})\n`).join('')}${s.inch ? 'G20' : 'G21'} G90 G17 ${s.wcs ?? 'G54'}\n`;
  for (const o of s.shuffle ? [...list].reverse() : list) {
    const { arc } = o;
    let path = o.path;
    if (arc && s.chords) {
      const n = Math.max(2, Math.ceil(Math.abs(arc.a1 - arc.a0) / (2 * Math.acos(1 - 0.009 / arc.r))));
      path = [...path, ...Array.from({ length: n }, (_, i) => arcAt(arc, (i + 1) / n))];
    }
    const turn = arc && !s.chords;
    const far = turn && s.back;
    if (s.back && !turn) path = [[path.at(-1)![0], path.at(-1)![1], 2], ...path.slice(1).reverse()];
    if (far) path = [[...arcAt(arc, 1).slice(0, 2), 2] as unknown as P, arcAt(arc, 1)];
    out += `T${o.tool + 1} M6\n${up}G0 X${N(path[0]![0])} Y${N(path[0]![1])}\nG0 Z${N(path[0]![2])}\n`;
    path.slice(1).forEach((q, i) => {
      if (s.split) out += `G1 ${at(q.map((v, k) => (v + path[i]![k]!) / 2) as P)} F100\n`;
      out += `G1 ${at(q)} F100\n`;
    });
    if (turn) {
      const [b, e] = [arcAt(arc, far ? 1 : 0), arcAt(arc, far ? 0 : 1)];
      out += `${arc.a1 > arc.a0 !== !!far ? 'G3' : 'G2'} ${at(e)} I${N(arc.cx - b[0])} J${N(arc.cy - b[1])}\n`;
    }
    out += up;
  }
  return `${out}M30\n`;
}
function part(d: ReturnType<typeof dice>): Op[] {
  return Array.from({ length: 3 }, (): Op => {
    const [x, y, z] = [d.r(15, 75), d.r(15, 60), -d.r(0.5, 6)];
    const tool = d.pick([0, 1, 2, 3]);
    const kind = d.pick(['hole', 'slot', 'arc', 'slope']);
    if (kind === 'hole') return { tool: 4, path: [[x, y, 2], [x, y, z]] };
    if (kind === 'arc') {
      const a0 = d.r(0, 6);
      const arc = { cx: x, cy: y, r: d.r(3, 14), a0, a1: a0 + d.pick([-1, 1]) * d.r(0.6, 6), z };
      const p = arcAt(arc, 0);
      return { tool, path: [[p[0], p[1], 2], p], arc };
    }
    return { tool, path: [[x, y, 2], [x, y, z], [d.r(5, 95), d.r(5, 75), kind === 'slope' ? -d.r(0.5, 6) : z], [d.r(5, 95), d.r(5, 75), z]] };
  });
}
const BOX = { stock: () => ({ min: [0, 0, -12] as [number, number, number], max: [100, 80, 0] as [number, number, number] }) };

describe('무작위 짝', () => {
  const styles: Style[] = [{ shuffle: true }, { back: true }, { chords: true }, { inch: true }, { wcs: 'G55' }, { split: true }, { high: 25 }, { inch: true, back: true, chords: true, split: true, shuffle: true }];
  it('같은 모양을 다르게 깎은 짝에서 다르다고 하지 않는다', () => {
    const d = dice(590);
    const wrong: string[] = [];
    let n = 0;
    for (let i = 0; i < 24; i++) {
      const p = part(d);
      const a = emit(p);
      for (const style of [styles[i % styles.length]!]) {
        const r = compare(a, emit(p, style), { ...BOX, cells: i % 2 ? 20 : 40 });
        n++;
        if (r.places.length || r.doubts.length) wrong.push(`${i} ${JSON.stringify(style)} ${r.places.length} ${r.doubts.join()}`);
      }
    }
    expect(n).toBe(24);
    expect(wrong).toEqual([]);
  });
  it('작은 곳 하나만 다르게 깎은 짝에서 같다고 하지 않는다', () => {
    const d = dice(24);
    const wrong: string[] = [];
    let n = 0;
    for (let i = 0; i < 12; i++) {
      const p = part(d);
      const [x, y, z] = [d.r(10, 70), d.r(10, 50), -d.r(1, 5)];
      const box: P[] = [[x + 5, y + 5, 2], [x + 5, y + 5, z], [x + 13, y + 5, z], [x + 13, y + 13, z], [x + 5, y + 13, z], [x + 5, y + 5, z]];
      // 맨 나중에 깎는 깊은 포켓이라 앞 공정에 덮이지 않는다: 바닥 0.015 더, 모서리 한 곳, 작은 구멍, 소재 가장자리
      const deep = box.map(([a, b, c]): P => [a, b, c > 0 ? c : c - 6.5]);
      const more: Op[] = [
        { tool: 0, path: deep.map(([a, b, c]): P => [a, b, c > 0 ? c : c - 0.015]) },
        { tool: 1, path: [[x + 6, y + 6, 2], [x + 6, y + 6, deep[1]![2]], [x + 3, y + 3, deep[1]![2]]] },
        { tool: 5, path: [[x + 9, y + 9, 2], [x + 9, y + 9, deep[1]![2] - 0.05]] },
        { tool: 5, path: [[-2, d.r(5, 75), z - 6.5], [-0.4, 0, z - 6.5]] },
      ];
      more[3]!.path[1]![1] = more[3]!.path[0]![1];
      for (const [k, extra] of more.entries()) {
        const with0 = [...p, { tool: 0, path: deep }];
        const r = compare(emit(with0), emit([...with0, extra]), { ...BOX, cells: i % 2 ? 20 : 40 });
        n++;
        const at = r.places[0]?.at;
        const near = at && (k === 3 ? at[0] <= 0.2 : at[0] > x - 0.1 && at[0] < x + 18.1 && at[1] > y - 0.1 && at[1] < y + 18.1);
        if (r.places.length !== 1 || !r.places[0]!.more || !near) wrong.push(`${i}/${k} ${r.places.length} ${at?.join(' ')}`);
      }
    }
    expect(n).toBe(48);
    expect(wrong).toEqual([]);
  });
  it('점 하나의 날 높이(lowAt)가 격자의 깎기와 같다', () => {
    const d = dice(7);
    const box = { min: [0, 0, -10] as [number, number, number], max: [40, 30, 0] as [number, number, number] };
    let [worst, n] = [0, 0];
    for (const t of [prepareTool({ kind: 'flat', diameter: 6, corner: 0, angle: 118 }), prepareTool({ kind: 'ball', diameter: 8, corner: 4, angle: 118 }), prepareTool({ kind: 'bull', diameter: 10, corner: 2, angle: 118 }), prepareTool({ kind: 'drill', diameter: 7, corner: 0, angle: 118 })])
      for (let i = 0; i < 6; i++) {
        const g = new HeightGrid(gridFor(box, 20));
        const s = [d.r(0, 40), d.r(0, 30), -d.r(0, 8), d.r(0, 40), d.r(0, 30), -d.r(0, 8)] as const;
        g.stampSegment(...s, t);
        for (let k = 0; k < g.h.length; k++) {
          const low = Math.min(0, Math.max(-10, lowAt(t, ...s, g.spec.x0 + (k % g.spec.nx) * g.spec.dx, g.spec.y0 + Math.floor(k / g.spec.nx) * g.spec.dy)));
          worst = Math.max(worst, Math.abs(low - g.h[k]!));
          if (g.h[k]! < 0) n++;
        }
      }
    expect(n).toBeGreaterThan(500);
    expect(worst).toBeLessThan(2e-3);
  });
  it('이미 더 깊은 점은 날 높이를 셈하지 않고 건너뛴다: 답은 같고, 0.4 옆을 지난 볼 뒤에는 대부분 건너뛴다', () => {
    const d = dice(12);
    const t = [prepareTool({ kind: 'ball', diameter: 6, corner: 3, angle: 118 }), prepareTool({ kind: 'bull', diameter: 10, corner: 2, angle: 118 }), prepareTool({ kind: 'drill', diameter: 7, corner: 0, angle: 118 })];
    const [wrong, all, skipped] = [[], [0, 0, 0], [0, 0, 0]] as [number[][], number[], number[]];
    for (let i = 0; i < 3000; i++) {
      const k = i % 3;
      const s = [0, 0, d.r(0, 1) - 3, 1, d.r(0, 1) - 0.5, d.r(0, 1) - 3] as const;
      const [x, y] = [d.r(0, 11) - 5, d.r(0, 11) - 5];
      const low = lowAt(t[k]!, ...s, x, y);
      const cur = lowAt(t[k]!, s[0], s[1] + 0.4, s[2], s[3], s[4] + 0.4, s[5], x, y);
      if (low === Infinity || cur === Infinity) continue;
      const got = lowAt(t[k]!, ...s, x, y, cur);
      all[k]!++;
      if (got === Infinity) skipped[k]!++;
      if (Math.min(cur, got) !== Math.min(cur, low)) wrong.push([k, x, y]);
    }
    expect(wrong).toEqual([]);
    expect(Math.min(...all)).toBeGreaterThan(200);
    expect(skipped[0]! / all[0]!).toBeGreaterThan(0.4);
  });
});

describe('같은 조건과 모르는 것', () => {
  const base = HEAD + EDGE + pocket(-2);
  it('인치로 적은 같은 부품은 같고, 자리와 부피는 연 문서의 단위로', () => {
    const r = compare(base, inches(base));
    expect([r.places.length, r.doubts, r.ready.units]).toEqual([0, [], 'mm']);
    const back = compare(inches(base), HEAD + EDGE + pocket(-2.2));
    expect(back.ready.units).toBe('inch');
    expect(Math.abs((back.more * 25.4 ** 3) / 175.71 - 1)).toBeLessThan(0.02);
    expect(back.places[0]!.depth * 25.4).toBeCloseTo(0.2, 2);
  });
  it('소재: 두 쪽을 모두 담는 상자, 적은 크기가 다르면 같다고 하지 않는다, 깎기 탭에서 정했으면 그것', () => {
    const wide = HEAD + EDGE.replace('X100', 'X120').replace('Y80', 'Y60') + pocket(-3);
    const [p, q, both] = [setup(base, base), setup(wide, wide), setup(base, wide)] as ShapeReady[];
    expect(both!.box).toEqual({ min: p!.box.min.map((v, i) => Math.min(v, q!.box.min[i]!)), max: p!.box.max.map((v, i) => Math.max(v, q!.box.max[i]!)) });
    expect(both!.box).not.toEqual(p!.box);
    expect(both).toMatchObject({ from: '두 쪽의 절삭 범위로 어림한 소재', doubts: [] });
    const blk = (x: number): string => `BEGIN PGM A MM\nBLK FORM 0.1 Z X+0 Y+0 Z-20\nBLK FORM 0.2 X+${x} Y+80 Z+0\nTOOL CALL 1 Z S2000 DR+0\nL X+20 Y+40 Z+5 R0 FMAX\nL Z-3 F200\nL X+80\nL Z+5 FMAX\nEND PGM A MM\n`;
    const o = { names: ['a.h', 'b.h'] as [string, string], tools: { 1: { diameter: 10, kind: 'flat' as const } } };
    expect(compare(blk(100), blk(100), o)).toMatchObject({ doubts: [], identical: true, ready: { from: '파일에 적은 소재', box: { min: [0, 0, -20], max: [100, 80, 0] } } });
    // 소재를 깎는 이동이 똑같아도 소재가 다르면 남는 모양은 같지 않다
    expect(compare(blk(100), blk(120), o)).toMatchObject({ doubts: ['파일에 적은 소재가 다릅니다(100 × 80 × 20 mm → 120 × 80 × 20 mm). 둘을 모두 담는 상자에서 깎았습니다.'], identical: true, ready: { box: { max: [120, 80, 0] } } });
    const box = { min: [-10, -10, -30], max: [110, 90, 0] } as const;
    expect(setup(base, base, { stock: () => box as never })).toMatchObject({ box, from: '깎기 탭에서 정한 소재', doubts: [] });
  });
  it('공구: 두 파일이 다르게 적은 지름은 깎기 탭의 값을 연 문서에만, 한쪽만 적었으면 빌리고 모르는 것으로', () => {
    const own = setup(slot(10), slot(12), { tools: { 1: { diameter: 11 } } }) as ShapeReady;
    expect(own.input.sides.map((s) => s.tools[0]!.tool.r)).toEqual([5.5, 6]);
    expect(own.notes.map(plainText)).toEqual([expect.stringMatching(/^파일마다 공구가 달라 깎기 탭의 값을 연 문서에만 쓴 공구: T1/)]);
    const both = setup(slot(10), slot(10), { tools: { 1: { diameter: 11 } } }) as ShapeReady;
    expect(both.input.sides.map((s) => s.tools[0]!.tool.r)).toEqual([5.5, 5.5]);
    // 깎기 탭의 지름은 연 문서의 단위(mm)다
    const mixed = setup(slot(10), inches(slot(10)), { tools: { 1: { diameter: 11 } } }) as ShapeReady;
    expect(mixed.input.sides.map((s) => s.tools[0]!.tool.r)).toEqual([5.5, expect.closeTo(5.5, 9)]);
    // 견준 파일이 스스로 적은 날(지름 · 끝 모양)은 연 문서를 보고 고른 값으로 덮지 않는다 — 덮으면 다른 날이 같은 날이 된다
    const bare = slot(10).replace(/\(T1.*\n/, '');
    const tip = (t: string): string => slot(10).replace(/\(T1.*\n/, `(T1 D=10. ${t})\n`);
    const said = (a: string, b: string, t: object): unknown[] => {
      const r = compare(a, b, { tools: { 1: t } });
      return [r.places.length > 0, r.doubts.length, r.ready.notes.length];
    };
    expect([
      said(bare, slot(10), { diameter: 8, kind: 'flat' }),
      said(bare, slot(10), { diameter: 10, kind: 'flat' }),
      said(slot(10), bare, { diameter: 12, kind: 'flat' }),
      said(slot(10), tip('CR=5. - BALL END MILL'), { kind: 'flat' }),
      said(slot(10), tip('CR=2. - BULL NOSE END MILL'), { kind: 'bull', corner: 1 }),
      said(slot(10), tip('TAPER=118deg - DRILL'), { kind: 'flat' }),
      said(bare, tip('TAPER=118deg - DRILL'), { diameter: 10, kind: 'drill', angle: 90 }),
    ]).toEqual([[true, 0, 1], [false, 0, 0], [false, 0, 0], [true, 0, 1], [true, 0, 1], [true, 0, 1], [true, 0, 1]]);
    const lent = compare(slot(10), bare.replace('X80', 'X80.001'));
    expect(lent.places).toEqual([]);
    expect(lent.doubts).toEqual([expect.stringMatching(/^견준 파일 · 지름을 적지 않아 다른 쪽 파일의 지름으로 깎은 공구: T1/), expect.stringMatching(/^견준 파일 · 날 끝 모양을 몰라 평 엔드밀로 깎은 공구: T1/)]);
    // 소재를 깎는 이동이 똑같아도 날이 다르면 같은 것이 아니다. 두 쪽 모두 모르는 같은 번호는 같은 날이다
    expect(compare(bare, bare).doubts).toEqual([]);
    expect(compare(bare, bare.replace('X80', 'X80.001')).doubts).toEqual([expect.stringMatching(/^지름을 몰라 기본값\(6 mm\)으로 깎은 공구: T1/), expect.stringMatching(/^날 끝 모양을 몰라/)]);
  });
  it('보정 · 작업 좌표계 · 자리를 모르는 이동이 있으면 같다고 하지 않는다', () => {
    const comp = (d: number): string => slot(10).replace('G1 X80', `G1 G41 D${d} X80`).replace(/G0 Z5\n$/, 'G0 Z5\nG40\n');
    expect(compare(comp(1), comp(1)).doubts).toEqual([]);
    expect(compare(comp(1), comp(2)).doubts).toEqual([expect.stringMatching(/^반지름 보정\(G41\/G42\)을 켠 절삭 1개는/)]);
    expect(compare(slot(10), comp(1)).doubts).toEqual([expect.stringMatching(/^견준 파일 · 반지름 보정/)]);
    const two = `${slot(10)}G55\nG0 X20 Y60\nG1 Z-3 F100\nG1 X80\nG0 Z5\n`;
    expect(compare(two, two).doubts).toEqual([expect.stringMatching(/^작업 좌표계를 둘 이상 쓰는데\(G54, G55\)/)]);
    // 기계 원점에서 돌아오는 절삭: 곧게 내려오면 어디서 오든 같고, 비스듬하면 시작 자리를 모른다
    const home = (to: string): string => slot(10).replace('G0 Z5\n', `G0 Z5\nG91 G28 Z0\nG90\n${to} F100\nX90\nG0 Z5\n`);
    const start = ['G1 Z-2', 'G1 X85 Z-2'].map((to) => compare(home(to), home(to).replace('X90', 'X90.001')).doubts);
    expect(start).toEqual([[], [expect.stringMatching(/^시작 자리를 몰라 어림한 절삭 1개/)]]);
  });
  it('차례로 이은 프로그램과 합친 것: 나눈 자리와 차례가 달라도 같고, 한 공정의 깊이가 다르면 그곳만', () => {
    const at = [[50, 20], [80, 60]];
    const op = (body: string): string => `${HEAD}${body}G91 G28 Z0\nM30\n%\n`;
    const whole = HEAD + EDGE + pocket(-2) + holes(at);
    const split = [op(EDGE + pocket(-2)), op(holes(at))];
    const same = [compare(whole, split), compare(split, whole), compare(split, [op(holes(at)), op(pocket(-2, true)), op(EDGE)])];
    expect(same.map((r) => [r.places.length, r.doubts])).toEqual([[0, []], [0, []], [0, []]]);
    const r = compare(whole, [split[0]!, op(holes(at).replace('Z-5', 'Z-4'))]);
    expect(r.places.map((q) => [q.more, Number(q.depth.toFixed(3)), Math.round(q.at[0]), Math.round(q.at[1])])).toEqual([[false, 1, 50, 20]]);
  });
  it('면이 여럿인 프로그램: 똑바로 선 면을 견주고, 다른 면의 절삭 수를 말하며 같다고 하지 않는다. 기운 면 하나뿐이면 그 면을', () => {
    const face = (z: number): string => `G68.2 X0 Y0 Z0 I0 J90 K0\nG53.1\nG0 X5 Y5 Z20\nG1 Z${z} F300\nG1 X40\nG0 Z20\nG69\n`;
    const top = `${slot(10)}G0 Z60\n`;
    const r = compare(top + face(-4), top.replace('X80', 'X80.001') + face(-9));
    expect([r.places.length, r.ready.face, r.doubts]).toEqual([0, 'up', [expect.stringMatching(/^고른 면 밖에서 깎거나 방향을 모르는 절삭 \d개는 견주지 않았습니다\.$/)]]);
    const only = (z: number): string => `${HEAD}T1 M6\nG0 X0 Y0 Z50\n${face(z)}`;
    const tilted = compare(only(-4), only(-5));
    expect(tilted.ready.frame).toBeTruthy();
    // 길이 35의 홈을 1 더 깊게
    expect(Math.abs(tilted.more / (350 + 25 * Math.PI) - 1)).toBeLessThan(0.02);
    expect(compare(only(-4), only(-4)).doubts).toEqual([]);
    expect(setup(only(-4), slot(10))).toBe('두 파일에 같은 방향에서 깎는 면이 없어 깎은 모양을 견주지 않습니다.');
  });
  it('판재: 차례가 달라도 같고, 구멍 깊이 하나가 다르면 그곳만, 판 크기가 다르거나 옆면 구멍이 있으면 같다고 하지 않는다', () => {
    const drill = (x: number, ti: number): string[] => ['', '<102 \\BohrVert\\', `XA="${x}"`, 'YA="60"', 'BM="LS"', `TI="${ti}"`, 'DU="8"', 'AN="1"', 'MI="0"', 'S_="1"', 'AB="32"', 'WI="0"'];
    const pocketAt = (ti: number): string[] => ['', '<112 \\Tasche\\', 'XA="150"', 'YA="120"', 'LA="80"', 'BR="40"', 'RD="5"', 'WI="0"', `TI="${ti}"`, 'ZT="0"', 'XY="80"', 'T_="101"', 'F_="5"'];
    const side = ['', '<103 \\BohrHoriz\\', 'XA="0"', 'YA="60"', 'ZA="9.5"', 'BM="XP"', 'DU="8"', 'TI="30"', 'ANA="20"'];
    const panel = (items: string[][], la = 300): string => ['[H', 'VERSION="4.0 Alpha"', `_BSX=${la}`, '_BSY=200', '_BSZ=19', '', '<100 \\WerkStck\\', `LA="${la}"`, 'BR="200"', 'DI="19"', ...items.flat(), '', '!', ''].join('\n');
    const names: [string, string] = ['a.mpr', 'b.mpr'];
    const base = panel([drill(50, 12), drill(250, 12), pocketAt(6)]);
    expect(compare(base, panel([pocketAt(6), drill(250, 12), drill(50, 12)]), { names })).toMatchObject({ places: [], doubts: [] });
    const r = compare(base, panel([drill(50, 12), drill(250, 10), pocketAt(6)]), { names });
    expect(r.places.map((q) => [q.more, Number(q.depth.toFixed(3)), Math.round(q.at[0]), Math.round(q.at[1])])).toEqual([[false, 2, 250, 60]]);
    expect(Math.abs(r.less / (Math.PI * 16 * 2) - 1)).toBeLessThan(0.03);
    expect(compare(base, panel([drill(50, 12), drill(250, 12), pocketAt(6)], 320), { names }).doubts).toEqual(['파일에 적은 소재가 다릅니다(300 × 200 × 19 mm → 320 × 200 × 19 mm). 둘을 모두 담는 상자에서 깎았습니다.']);
    expect(compare(base, panel([drill(50, 12), drill(250, 12), pocketAt(6), side]), { names }).doubts).toEqual([expect.stringMatching(/^견준 파일 · 깎아 보지 않은 가공 1개 · 옆면 가공/)]);
  });
  it('견줄 수 없는 꼴은 까닭을 말한다', () => {
    const lathe = 'O1\nG50 S2000\nG96 S200 M3\nT0101\nG0 X50 Z2\nG71 U2 R1\nG71 P10 Q20 U.5 W.1 F.2\nN10 G0 X20\nG1 Z-20\nN20 X50\nM30\n';
    expect(setup(slot(10), lathe)).toMatch(/^견준 파일 · /);
    expect(setup(lathe, slot(10))).toMatch(/^연 문서 · /);
  });
});

describe('다른 번호를 적은 주석의 지름은 그 공구의 것이 아니다', () => {
  it('목록에 없는 공구를 부른 줄 바로 앞의 주석(T2 …)을 빌리지 않고, 번호 없는 주석과 제 번호의 주석은 그대로 읽는다', () => {
    const said = (comment: string): number | undefined => read(`%\nO1\n${comment}\nT1 M6\nG21 G90 G0 X0 Y0 Z5\nG1 Z-1 F100\nG1 X10\nM30\n%\n`, 'a.nc').nc!.tools.find((t) => t.number === 1)?.diameter;
    const at = ['(T2 D=6. - DRILL)', '(TOOL 2 - 6MM DRILL)', '(TOOL 10 MM ENDMILL)', '(TOOL 1 DIA 10 ENDMILL)', '(6MM DRILL)', '(T1 10MM ENDMILL)'].map((c) => [c, said(c)]);
    expect(at).toEqual([['(T2 D=6. - DRILL)', undefined], ['(TOOL 2 - 6MM DRILL)', undefined], ['(TOOL 10 MM ENDMILL)', 10], ['(TOOL 1 DIA 10 ENDMILL)', 10], ['(6MM DRILL)', 6], ['(T1 10MM ENDMILL)', 10]]);
    // 깎기 탭이 원문에서 찾는 것도
    const rows = (comment: string): (string | number)[][] => (setup(slot(10).replace(/\(T1.*\n\(T2.*\n/, `${comment}\n`), slot(10)) as ShapeReady).input.sides[0].tools.map((t) => [t.number, t.tool.r]);
    expect([rows('(T2 D=8. - DRILL)'), rows('(8MM ENDMILL)')]).toEqual([[[1, 5]], [[1, 4]]]);
  });
});
