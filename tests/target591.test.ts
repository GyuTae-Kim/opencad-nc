/**
 * 591차: 목표 모양(STL)과 견주는 셈(src/sim/target.ts · shape.ts)과 준비(src/app/shape-setup.ts goalSetup).
 * 손으로 부피를 셀 수 있는 부품과, 같은 모양을 다르게 적은 짝 · 작은 곳 하나만 다르게 깎은 짝(두 방향)을 본다. 격자는 긴 변 40칸, 허용치는 0.05 mm.
 */
import { describe, expect, it } from 'vitest';
import { stockStl } from '../src/app/export-data';
import { faceKey } from '../src/app/faces';
import { plainText } from '../src/app/filetext';
import { parseForView } from '../src/app/payload';
import { goalSetup, goalTurns, shapeSetup, type GoalPlace, type ShapeDoc, type ShapeOptions, type ShapeReady } from '../src/app/shape-setup';
import { SimEngine } from '../src/sim/engine';
import { faceMatrix } from '../src/sim/face';
import { HeightGrid, MARK_LESS, MARK_MORE, MAX_GRID_NODES, gridFor } from '../src/sim/grid';
import { buildWalls, fanIndices, gridIndices, gridOrigin, takeDirtyTiles } from '../src/sim/mesh';
import type { SimBox } from '../src/sim/setup';
import { compareShapes, type ShapeResult } from '../src/sim/shape';
import { lookStl, readStl, type StlLook } from '../src/sim/target';
import { prepareTool } from '../src/sim/tool';
import { binary, moved, prism, round, steps, text, type Tri } from './stl-parts';

const read = (t: string): ShapeDoc => {
  const r = parseForView('a.nc', new TextEncoder().encode(t), { turns: true, part: true });
  return { nc: r.nc ?? null, mpr: null, scene: r.scene } as ShapeDoc;
};
interface Got extends ShapeResult {
  block?: string;
  look: StlLook;
  ready: ShapeReady;
  stock: SimBox | null;
  box: SimBox;
  doubts: string[];
  notes: string[];
  grid: HeightGrid | null;
}
type Options = Partial<GoalPlace> & Partial<Omit<ShapeOptions, 'stock'>> & { stock?: SimBox };
function compare(nc: string, data: ArrayBuffer, o: Options = {}): Got {
  const { unit = 'mm', shift = [0, 0, 0], tol = 0.05, stock, ...rest } = o;
  const d = read(nc);
  const stl = readStl(data);
  const look = lookStl(stl, goalTurns(d, { unit, shift, tol }, rest.face).turn, MAX_GRID_NODES);
  const g = goalSetup(d, look, { unit, shift, tol }, { tools: {}, stock: () => stock ?? null, wcs: (v) => `G${54 + v}`, phone: false, cells: 40, ...rest });
  if (!('input' in g.ready)) return { block: plainText(g.ready), look, stock: g.stock, box: g.box } as Got;
  const run = compareShapes(g.ready.input, stl);
  for (;;) {
    const r = run.next();
    if (r.done) return { ...r.value.result, grid: r.value.grid, look, ready: g.ready, stock: g.stock, box: g.box, doubts: g.ready.doubts.map((x) => plainText(x.text)), notes: g.ready.notes.map(plainText) };
  }
}
const box = (...v: number[]): SimBox => ({ min: v.slice(0, 3), max: v.slice(3) }) as unknown as SimBox;
/** 자리마다 [남음(+) · 파먹음(−), 부피, 깊이] */
const says = (r: Got): (string | number)[][] => (r.block ? [[r.block]] : r.places.map((p) => [p.more ? '+' : '-', Math.round(p.volume * 10) / 10, Math.round(p.depth * 100) / 100]));

const HEAD = '%\nO1\n(T1 D=10. CR=0. - FLAT END MILL)\n(T2 D=4. CR=0. - FLAT END MILL)\n(T3 D=6. CR=3. - BALL END MILL)\n(T4 D=6. CR=0. - FLAT END MILL)\nG21 G90 G17 G54\n';
/** 10~40 × 10~30 사각을 지름 10으로 판 포켓(안쪽 모서리마다 (1 − π/4) · 25가 남는다) */
const pocket = (z: number): string => `T1 M6\nG0 X15 Y15\nZ2\nG1 Z${z} F100\nG1 X35\nG1 Y25\nG1 X15\nG1 Y15\nG1 Y20\nG1 X35\nG0 Z5\n`;
const slot = (x: number, y: number, z = -3): string => `T2 M6\nG0 X${x} Y${y}\nZ2\nG1 Z${z} F100\nG1 X${x + 20}\nG0 Z5\n`;
const PLATE = box(0, 0, -20, 60, 40, 0);
const part = steps(-20, [[0, 0, 60, 40, 0], [10, 10, 40, 30, -5]]);
const CORNER = (1 - Math.PI / 4) * 25 * 5;
const corners = (list: readonly number[][] = [], sign = '+'): (string | number)[][] => [...list.map((v) => [sign, ...v] as (string | number)[]), ...Array.from({ length: 4 }, () => ['+', expect.closeTo(CORNER, 0), 5])] as never;

describe('STL 읽기', () => {
  it('이진은 크기로, 글은 낱말로 알아본다. 머리글이 solid로 시작하는 이진과 대문자 · CRLF · 이름에 낱말이 든 글도', () => {
    const upper = new TextDecoder().decode(text(part, 'facet vertex 1 2 3')).toUpperCase().replace(/\n/g, '\r\n');
    const kinds = [binary(part), binary(part, 'solid part facet normal'), text(part), new TextEncoder().encode(upper).buffer as ArrayBuffer].map((b) => {
      const s = readStl(b);
      const l = lookStl(s, null, MAX_GRID_NODES);
      return [s.text, l.count, l.bad, l.cut, l.closed, l.matched, l.min, l.max, l.under];
    });
    const want = [part.length, 0, false, true, true, [0, 0, -20], [60, 40, 0], 0];
    expect(kinds).toEqual([[false, ...want], [false, ...want], [true, ...want], [true, ...want]]);
  });

  it('잘린 파일과 읽지 못한 삼각형은 있는 만큼 읽고 센다. 삼각형이 없거나 STL이 아니면 그렇게 말한다', () => {
    const whole = binary(part);
    const look = (b: ArrayBuffer): (number | boolean)[] => {
      const l = lookStl(readStl(b), null, MAX_GRID_NODES);
      return [l.count, l.bad, l.cut, l.closed];
    };
    const nan = whole.slice(0);
    new DataView(nan).setFloat32(84 + 12, NaN, true);
    const t = new TextDecoder().decode(text(part));
    const enc = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
    expect([look(whole.slice(0, 84 + 50 * 10 + 7)), look(nan), look(enc(t.slice(0, t.lastIndexOf('vertex')))), look(enc(t.replace('vertex', 'vertex x')))]).toEqual([
      [10, 0, true, false],
      [part.length, 1, false, false],
      [part.length, 1, true, false],
      [part.length, 1, false, false],
    ]);
    const bad = [new ArrayBuffer(0), new ArrayBuffer(84), enc('solid a\nendsolid a\n'), enc('G0 X0 Y0 Z0\n'.repeat(3)), enc('G0 X0 Y0 Z0\n'.repeat(30))].map((b) => {
      try {
        return lookStl(readStl(b), null, MAX_GRID_NODES).count;
      } catch (e) {
        return (e as Error).message;
      }
    });
    expect(bad).toEqual(Array(5).fill('STL·3MF·OBJ 파일이 아니거나 삼각형이 없습니다'));
  });
});

describe('손으로 센 부피와 깊이', () => {
  it('사각 포켓: 맞게 깎으면 안쪽 모서리 넷만 남고, 0.2 덜 깎으면 바닥이 남고, 0.2 더 깎으면 바닥을 파먹는다', () => {
    expect(says(compare(HEAD + pocket(-5), binary(part), { stock: PLATE }))).toEqual(corners());
    // (600 − 모서리 21.46) × 0.2
    expect(says(compare(HEAD + pocket(-5.2), binary(part), { stock: PLATE }))).toEqual(corners([[115.7, 0.2]], '-'));
    const under = compare(HEAD + pocket(-4.8), binary(part), { stock: PLATE });
    expect(under.places).toHaveLength(1);
    expect(under.more).toBeCloseTo(115.7 + 4 * CORNER, -1);
    // 모서리와 이어진 바닥: 가장 깊은 곳은 5, 평균은 0.4쯤
    expect([under.places[0]!.depth, under.places[0]!.volume / under.places[0]!.area < 0.5, under.places[0]!.area]).toEqual([5, true, expect.closeTo(600, -1)]);
    const g = compare(HEAD + pocket(-5.2), binary(part), { stock: PLATE }).grid!;
    expect([g.mark.includes(MARK_MORE), g.mark.includes(MARK_LESS)]).toEqual([true, true]);
  });

  it('홈 하나가 빠지면 그 홈만큼 남고, 칸보다 작은 목표의 홈(0.4 × 0.4)도 놓치지 않는다', () => {
    const plate = (...more: number[][]): ArrayBuffer => binary(steps(-10, [[0, 0, 100, 80, 0], [8, 8, 32, 12, -3], ...more]));
    const S = box(0, 0, -10, 100, 80, 0);
    // 둥근 끝 밖의 모서리 넷은 칸보다 작아 두 끝에 하나씩: 2 × (1 − π/4) · 4 · 3
    const ends = (1 - Math.PI / 4) * 4 * 2 * 3;
    const ok = compare(HEAD + slot(10, 10), plate(), { stock: S });
    expect(says(ok)).toEqual([['+', expect.closeTo(ends, 0), 3], ['+', expect.closeTo(ends, 0), 3]]);
    const gone = compare(HEAD + slot(10, 10), plate([48, 38, 72, 42, -3]), { stock: S });
    expect(gone.places[0]).toMatchObject({ more: true, depth: 3, at: [60, 40, 0, -3], thin: false });
    expect(gone.places[0]!.volume).toBeCloseTo(24 * 4 * 3, -1);
    const tiny = compare(HEAD + slot(10, 10), plate([60.3, 40.3, 60.7, 40.7, -1]), { stock: S }).places[2]!;
    expect([tiny.more, tiny.thin, tiny.depth, tiny.volume]).toEqual([true, true, 1, expect.closeTo(0.16, 2)]);
  });

  it('원통 보스와 구의 일부: 맞게 깎은 것은 같고, 반지름을 0.2 더 깎으면 그 고리만큼 파먹는다', () => {
    const boss = (r: number): string => `${HEAD}T1 M6\n${[r, r + 6, r + 12, r + 18, r + 24, r + 30, r + 34].map((q) => `G0 X${30 + q} Y30\nZ2\nG1 Z-5 F100\nG3 X${30 + q} Y30 I-${q} J0\n`).join('')}G0 Z5\n`;
    const stl = binary(round(30, 30, 30, -15, [[0, 0], [10, 0], [10, -5]], 176));
    const S = box(0, 0, -15, 60, 60, 0);
    expect(says(compare(boss(15), stl, { stock: S }))).toEqual([]);
    expect(says(compare(boss(14.8), stl, { stock: S }))).toEqual([['-', expect.closeTo(Math.PI * (100 - 9.8 ** 2) * 5, 0), 5]]);
    // 볼 끝을 3 mm 찔러 넣은 자리 = 반지름 3인 반구
    const bowl = Array.from({ length: 21 }, (_, k): [number, number] => [3 * Math.sin((k * Math.PI) / 40), -3 * Math.cos((k * Math.PI) / 40)]);
    const dimple = binary(round(20, 20, 20, -10, bowl, 64));
    const D = box(0, 0, -10, 40, 40, 0);
    const plunge = (z: number): string => `${HEAD}T3 M6\nG0 X20 Y20\nZ2\nG1 Z${z} F100\nG0 Z5\n`;
    expect(says(compare(plunge(-3), dimple, { stock: D }))).toEqual([]);
    expect(says(compare(plunge(-3.2), dimple, { stock: D }))).toEqual([['-', expect.closeTo(Math.PI * 9 * 0.2, 0), expect.closeTo(0.2, 1)]]);
    expect(says(compare(plunge(0), dimple, { stock: D }))).toEqual([['+', expect.closeTo((2 / 3) * Math.PI * 27, 0), 3]]);
  });

  it('45° 빗면을 볼 끝으로: 법선으로 0.04 어긋난 것은 같고 0.1 어긋나면 온 면이 다르다', () => {
    const ramp = binary(prism([[0, -20], [40, -20], [40, 0], [20, 0]], 0, 30));
    /** 면(z = x − 20)에서 법선으로 off만큼 띄운 볼 */
    const passes = (off: number): string => {
      let t = `${HEAD}T3 M6\nG0 X-10 Y-5 Z10\n`;
      for (let k = 0; k <= 42; k++) {
        const s = (3 + off) * Math.SQRT1_2;
        t += `G1 X${(k / 2 - s).toFixed(4)} Y${k % 2 ? 35 : -5} F500\nZ${(k / 2 - 20 + s - 3).toFixed(4)}\nY${k % 2 ? -5 : 35}\n`;
      }
      return `${t}G0 Z10\n`;
    };
    const S = box(0, 0, -20, 40, 30, 0);
    const at = (off: number): Got => compare(passes(off), ramp, { stock: S });
    expect([says(at(0)), says(at(-0.04))]).toEqual([[], []]);
    const over = at(-0.1);
    expect([over.places.length, over.places[0]!.more, over.places[0]!.depth]).toEqual([1, false, expect.closeTo(0.1 * Math.SQRT2, 2)]);
    const under = at(0.1);
    expect([under.places.length, under.places[0]!.more]).toEqual([1, true]);
  });

  it('큰 소재의 작은 한 곳: 800 × 600 소재에서 지름 4 구멍 하나가 빠지거나 0.07 깊어도 걸리고, 맞으면 같다', () => {
    const stl = binary([...steps(-20, [[0, 0, 800, 600, 0], [388, 288, 412, 312, -20]]), ...round(400, 300, 12, -20, [[0, -5], [2, -5], [2, 0]], 48)]);
    const S = box(0, 0, -20, 800, 600, 0);
    const hole = (z: number): string => `${HEAD}T2 M6\nG0 X400 Y300\nZ2\nG1 Z${z} F100\nG0 Z5\n`;
    const got = [-5, -5.07, 0].map((z) => compare(hole(z), stl, { stock: S }));
    expect(got.map((r) => r.look.closed && r.look.matched)).toEqual([true, true, true]);
    expect(got.map(says)).toEqual([[], [['-', expect.closeTo(0.9, 1), 0.07]], [['+', expect.closeTo(20 * Math.PI, 0), 5]]]);
  });
});

describe('같은 모양을 다르게 적은 STL', () => {
  it('단위 · 글 · 삼각형 차례 · 통째로 뒤집힌 방향이 달라도 같은 답', () => {
    const base = HEAD + pocket(-5);
    const mixed = part.map((t, k) => [k * 7919 % 1009, t] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    const flip = (t: Tri): Tri => [...t.slice(3, 6), ...t.slice(0, 3), ...t.slice(6)];
    const got = [
      compare(base, text(part), { stock: PLATE }),
      compare(base, binary(moved(part, 1 / 25.4)), { stock: PLATE, unit: 'inch' }),
      compare(base, binary(mixed), { stock: PLATE }),
      compare(base, binary(part.map(flip)), { stock: PLATE }),
      compare(base, binary(moved(part, 1, [100, 50, 20])), { stock: PLATE, shift: [-100, -50, -20] }),
    ];
    expect(got.map(says)).toEqual(Array(5).fill(corners()));
    expect(got.flatMap((r) => [...r.doubts, ...r.notes])).toEqual([]);
  });

  it('인치 프로그램도 문서의 단위로 견준다', () => {
    const inch = (t: string): string => t.replace('G21', 'G20').replace(/D=([\d.]+)/g, (_, v: string) => `D=${Number(v) / 25.4}`).replace(/([XYZ])(-?[\d.]+)/g, (_, a: string, v: string) => a + (Number(v) / 25.4).toFixed(5));
    const S = { min: PLATE.min.map((v) => v / 25.4), max: PLATE.max.map((v) => v / 25.4) } as SimBox;
    const r = compare(inch(HEAD + pocket(-5)), binary(part), { stock: S, tol: 0.002 });
    expect([r.places.length, r.more * 25.4 ** 3]).toEqual([4, expect.closeTo(4 * CORNER, 0)]);
  });

  it('한 칸 옮겨 놓으면 두 쪽 벽이 모두 다르고, 소재 밖으로 나간 만큼을 적는다', () => {
    const r = compare(HEAD + pocket(-5), binary(part), { stock: PLATE, shift: [1.5, 0, 0] });
    expect([r.places.some((p) => p.more), r.places.some((p) => !p.more), r.doubts]).toEqual([true, true, ['목표 모양이 소재 밖으로 1.5 mm 나갑니다. 소재 안만 견줬습니다.']]);
    // 파먹은 벽: 1.5 × (20 − 모서리) × 5
    expect(r.less).toBeCloseTo(1.5 * 15 * 5, -1);
    const away = compare(HEAD + pocket(-5), binary(part), { stock: PLATE, shift: [0, 0, 20] });
    expect([away.block, away.stock, away.box.min]).toEqual(['목표 모양이 소재와 겹치지 않습니다. 파일의 단위와 놓는 자리를 고치십시오.', PLATE, [0, 0, 0]]);
  });
});

describe('같다고 하지 않는 까닭', () => {
  const JOINT = '목표 모양의 면이 서로 맞물리지 않습니다(빈틈, 겹친 면이나 뒤집힌 면). 빈틈은 뚫린 곳으로 봤고, 위에서 보이지 않는 면이 있는지는 다 가리지 못했습니다.';
  const HIDDEN = '목표 모양에 위에서 보이지 않는 면이 있습니다(옆에서 판 곳이나 아랫면의 모양). 그 면은 견주지 않았습니다.';
  const doubts = (t: readonly Tri[], nc = HEAD + pocket(-5)): string[] => compare(nc, binary(t), { stock: PLATE }).doubts;
  it('열린 STL, 겹친 면, 한 장만 뒤집힌 면', () => {
    const one = [...part];
    one[5] = [...one[5]!.slice(3, 6), ...one[5]!.slice(0, 3), ...one[5]!.slice(6)];
    expect([doubts(part), doubts(part.slice(1)), doubts([...part, part[0]!, part[0]!]), doubts(one)]).toEqual([[], [JOINT], [JOINT], [JOINT]]);
    // 겹친 면은 가장 높은 것 하나와 같다
    expect(says(compare(HEAD + pocket(-5), binary([...part, part[0]!, part[0]!]), { stock: PLATE }))).toEqual(corners());
  });

  it('옆 구멍과 아랫면의 모따기는 위에서 보이지 않는다. 평평한 아랫면은 까닭이 아니다', () => {
    // 옆으로 뚫린 사각 구멍: 두 판과 두 기둥
    const hollow = [...steps(-20, [[0, 0, 60, 40, -15]]), ...moved(part, 1)].slice(0, 12);
    const chamfer = prism([[2, -20], [58, -20], [60, -18], [60, 0], [0, 0], [0, -18]], 0, 40);
    const tunnel = [...prism([[0, -20], [60, -20], [60, -14], [0, -14]], 0, 40), ...prism([[0, -8], [60, -8], [60, 0], [0, 0]], 0, 40)];
    expect([doubts(hollow), doubts(chamfer), doubts(tunnel), doubts(steps(-20, [[0, 0, 60, 40, 0]]))]).toEqual([[], [HIDDEN], [HIDDEN], []]);
  });

  it('공구의 지름과 날 끝, 보정, 좌표계를 모르는 것도 한쪽만으로 센다', () => {
    const bare = (HEAD + pocket(-5)).replace(/\(T1.*\n/, '');
    const comp = HEAD + pocket(-5).replace('G1 X35\n', 'G41 D1 G1 X35\n').replace('G0 Z5', 'G40\nG0 Z5');
    const wcs = HEAD + pocket(-5) + 'G55\nT1 M6\nG0 X15 Y15\nG1 Z-1\nG0 Z5\n';
    expect([doubts(part, bare), doubts(part, comp), doubts(part, wcs)]).toEqual([
      ['지름을 몰라 기본값(6 mm)으로 깎은 공구: T1', '날 끝 모양을 몰라 평 엔드밀로 깎은 공구: T1'],
      [expect.stringMatching(/^반지름 보정\(G41\/G42\)을 켠 절삭 \d+개는 보정량을 몰라 적은 길로 깎았습니다\.$/)],
      [expect.stringMatching(/^작업 좌표계를 둘 이상 쓰는데\(G54, G55\)/)],
    ]);
  });

  it('회전축을 돌려 깎는 면은 돌릴 방향을 몰라 견주지 않는다', () => {
    const r = compare(`${HEAD}T1 M6\nG0 A90.\nG0 X15 Y15 Z5\nG1 Z-5 F100\nG1 X35\nG0 Z5\n`, binary(part));
    expect(r.block).toBe('회전축을 돌려 깎는 면은 목표 모양이 어느 쪽으로 도는지 알 수 없어 견주지 않습니다.');
  });
});

describe('소재', () => {
  const block = steps(-10, [[10, 10, 50, 40, 0]]);
  const around = (z: number, d = 5): string => `${HEAD}T1 M6\nG0 X${10 - d} Y${10 - d}\nZ2\nG1 Z${z} F100\nG1 X${50 + d}\nG1 Y${40 + d}\nG1 X${10 - d}\nG1 Y${10 - d}\nG0 Z5\n`;
  const S = box(-15, -15, -12, 75, 65, 0);
  it('둘레를 떼어 내고 남은 틀은 다른 곳으로 세지 않는다. 벽에 0.2 남은 살과 바닥에 남은 0.3은 센다', () => {
    const NOTE = '목표 모양의 아랫면(Z -10) 밑에 남은 소재는 견주지 않았습니다.';
    const ok = compare(around(-10.5), binary(block), { stock: S });
    // 소재 90 × 80에서 60 × 50(모서리 반지름 10 안팎)을 뺀 것 × 10
    expect([says(ok), ok.rest, ok.doubts, ok.notes, ok.grid!.mark.some((v) => v)]).toEqual([[], expect.closeTo((7200 - 3000 + (4 - Math.PI) * 25) * 10, -2), [], [NOTE], false]);
    const skin = compare(around(-10.5, 5.2), binary(block), { stock: S });
    expect([says(skin), skin.rest > 0]).toEqual([[['+', expect.closeTo(140 * 0.2 * 10, -1), 10]], true]);
    const onion = compare(around(-9.7), binary(block), { stock: S });
    expect([onion.places.length, onion.places[0]!.more, onion.rest]).toEqual([1, true, 0]);
    // 둘레를 깎지 않았으면 부품에 붙은 살이다
    const whole = compare(`${HEAD}T1 M6\nG0 X30 Y25\nZ1\nG1 Z0 F100\nG0 Z5\n`, binary(block), { stock: S });
    expect([says(whole), whole.rest]).toEqual([[['+', expect.closeTo(60000, -2), 10]], 0]);
  });

  it('정하지 않으면 절삭 범위와 목표 모양을 모두 담는 상자, 파일에 적은 소재는 그대로 쓴다', () => {
    const auto = compare(HEAD + pocket(-5), binary(part));
    expect([auto.ready.from, auto.ready.box, says(auto)]).toEqual(['절삭 범위와 목표 모양을 모두 담는 상자', PLATE, corners()]);
    expect(compare(HEAD + pocket(-5), binary(part), { stock: PLATE }).ready.from).toBe('깎기 탭에서 정한 소재');
  });

  it('기운 면이면 부품의 좌표인 STL을 그 면으로 돌려 견준다', () => {
    const tilt = (z: number): string => `${HEAD}T4 M6\nG0 X0 Y0 Z50\nG68.2 X0 Y0 Z0 I0 J90 K0\nG53.1\nG0 X5 Y5 Z20\nG1 Z${z} F300\nG1 X40\nG0 Z50\nG69\nM30\n`;
    // 면의 (x, y, z) = 부품의 (x, −z, y)
    const stl = binary(steps(-15, [[0, 0, 45, 10, 0], [2, 2, 43, 8, -4]]).map((t) => [0, 3, 6].flatMap((k) => [t[k]!, -t[k + 2]!, t[k + 1]!])));
    const ends = 2 * (1 - Math.PI / 4) * 9 * 4;
    const sum = (r: Got): (number | undefined)[] => [r.more, r.less, r.doubts.length];
    expect(sum(compare(tilt(-4), stl))).toEqual([expect.closeTo(2 * ends, 0), 0, 0]);
    expect(sum(compare(tilt(-4.2), stl))).toEqual([expect.closeTo(2 * ends, 0), expect.closeTo((35 * 6 + 9 * Math.PI) * 0.2, 0), 0]);
  });
});

describe('깎기 탭에서 고른 면', () => {
  const tilt = (z: number): string => `G0 X0 Y0 Z50\nG68.2 X0 Y0 Z0 I0 J90 K0\nG53.1\nG0 X5 Y5 Z20\nG1 Z${z} F300\nG1 X40\nG0 Z20\nG69\nG0 Z60\n`;
  const two = (up: number, side: number): string => HEAD + slot(10, 20, up) + tilt(side);
  const keys = read(two(-3, -4)).nc!.faces!.list.map(faceKey);
  const [up, side] = [keys.find((k) => k === 'up')!, keys.find((k) => k.startsWith('dir'))!];
  const set = (a: string, b: string, face: string | null): string | [string, boolean, number | string, number] => {
    const s = shapeSetup(read(a), read(b), { tools: {}, face, stock: () => null, wcs: (v) => `G${54 + v}`, phone: false, cells: 40 });
    if (!('input' in s)) return plainText(s);
    const run = compareShapes(s.input);
    for (;;) {
      const r = run.next();
      if (r.done) return [s.face, s.many, r.value.result.places.map((p) => p.depth.toFixed(2)).join(), s.doubts.length];
    }
  };
  it('두 파일: 고른 면을 견준다. 고르지 않았거나 없는 면이면 처음 고르는 면, 견준 파일이 그 면을 깎지 않으면 그렇게 말한다', () => {
    const [a, b] = [two(-3, -4), two(-3.3, -4.5)];
    expect([set(a, b, null), set(a, b, up), set(a, b, side), set(a, b, 'dir 1 0 0 0')]).toEqual([[up, true, '0.30', 1], [up, true, '0.30', 1], [side, true, '0.50', 1], [up, true, '0.30', 1]]);
    const only = HEAD + slot(10, 20);
    expect([set(a, only, up), set(a, only, side), set(only, a, side)]).toEqual([[up, true, '', 1], '깎기 탭에서 고른 면을 견준 파일에서는 깎지 않아 깎은 모양을 견주지 않습니다.', [up, false, '', 1]]);
  });
  it('목표 모양: 고른 면으로 돌려 견준다', () => {
    const stl = binary(steps(-15, [[0, 0, 45, 10, 0], [3, 3, 42, 7, -4]]).map((t) => [0, 3, 6].flatMap((k) => [t[k]!, -t[k + 2]!, t[k + 1]!])));
    const sum = (z: number, face: string): (number | boolean | string)[] => {
      const r = compare(two(-3, z), stl, { face });
      return [r.ready.face, r.ready.many, r.less];
    };
    expect([sum(-4, side), sum(-4.2, side)]).toEqual([[side, true, 0], [side, true, expect.closeTo((35 * 4 + 4 * Math.PI) * 0.2, 0)]]);
    // 똑바로 선 면의 절삭은 이 부품의 아래(Z 0 밑)다
    expect(compare(two(-3, -4), stl, { face: up }).block).toMatch(/^목표 모양이 소재와 겹치지 않습니다/);
  });
});

describe('이 앱이 저장한 깎은 모양 STL', () => {
  const FLAT = { kind: 'flat', corner: 0, angle: 118 } as const;
  const tools = new Map([[1, prepareTool({ ...FLAT, diameter: 10 })], [2, prepareTool({ ...FLAT, diameter: 4 })], [3, prepareTool({ kind: 'ball', diameter: 6, corner: 3, angle: 118 })]]);
  /** 깎기 탭의 「깎은 모양 STL로 저장」과 같은 길 */
  function save(nc: string, stock: SimBox, cells: number): ArrayBuffer {
    const ready = shapeSetup(read(nc), read(nc), { tools: {}, stock: () => stock, wcs: (v) => `G${54 + v}`, phone: false, cells }) as ShapeReady;
    const { moves } = ready.input.sides[0]!;
    const g = new HeightGrid(gridFor(stock, cells));
    const eng = new SimEngine(moves, g, (n) => tools.get(n)!, {});
    while (!eng.advance({ move: moves.count, frac: 0 }, Infinity));
    const origin = gridOrigin(g);
    g.dirty.fill(1);
    const tiles = takeDirtyTiles(g, origin, 'stock').map((t) => ({ positions: t.positions, indices: t.indices ?? (t.flat ? fanIndices(t.cols, t.rows) : gridIndices(t.cols, t.rows)), origin }));
    const w = buildWalls(g, origin, 'stock');
    const turned = ready.frame ? { matrix: faceMatrix(ready.frame) } : {};
    return stockStl(tiles as never, { positions: w.positions, indices: w.indices, origin, ...turned } as never, 'mm', !!ready.frame).data;
  }
  const S = box(0, 0, -15, 60, 60, 0);
  const work = (z: number): string => `${HEAD}T1 M6\nG0 X45 Y30\nZ2\nG1 Z${z} F100\nG3 X45 Y30 I-15 J0\nG0 Z5\nT3 M6\nG0 X20 Y10\nG1 Z-4\nG1 X50 Y14 Z-1\nG0 Z5\nT1 M6\nG0 X-3 Y-20\nZ-16\nG1 Y80\nG0 Z5\n`;
  const OWN = '이 앱이 저장한 깎은 모양이라 칸마다 잰 높이끼리만 견줬습니다. 칸보다 작은 차이는 알 수 없습니다.';

  it('같은 프로그램으로 다시 넣으면 차이가 0이고, 0.2 더 깎으면 걸린다. 칸보다 작은 차이는 알 수 없다고 적는다', () => {
    const got = [30, 47].map((cells) => compare(work(-5), save(work(-5), S, cells), { stock: S }));
    // 왼쪽 가장자리를 뚫고 지나가 STL의 상자가 소재보다 좁아도, 칸을 이어 온 소재를 견준다
    expect(got.map((r) => [says(r), r.doubts, r.probes, r.ready.input.spec.nx, r.look.min[0]! > 1])).toEqual([[[], [OWN], 0, 31, true], [[], [OWN], 0, 48, true]]);
    const deep = compare(work(-5.2), save(work(-5), S, 47), { stock: S });
    expect(says(deep)).toEqual([['-', expect.closeTo(Math.PI * (400 - 100) * 0.2, -1), 0.2]]);
    expect(deep.places[0]!.at.slice(2)).toEqual([expect.closeTo(-5.2, 4), expect.closeTo(-5, 4)]);
  });

  it('기운 면에서 저장한 것(장면의 좌표로 돌려 담은 것)도 그 면으로 되돌리면 차이가 0이다', () => {
    const tilt = (z: number, a: string): string => `${HEAD}T1 M6\nG0 X0 Y0 Z80\nG68.2 X11.3 Y-7.7 Z4.1 ${a}\nG53.1\nG0 X45 Y30 Z20\nG1 Z${z} F300\nG3 X45 Y30 I-15 J0\nG0 Z50\nG69\nM30\n`;
    const got = ['I0 J90 K0', 'I33 J21.7 K-14'].map((a) => [-5, -5.2].map((z) => compare(tilt(z, a), save(tilt(-5, a), S, 47), { stock: S })));
    expect(got.map((l) => l.map((r) => [says(r), r.doubts]))).toEqual(Array(2).fill([[[], [OWN]], [[['-', expect.closeTo(Math.PI * (400 - 100) * 0.2, -1), 0.2]], [OWN]]]));
  });

  it('머리글이 지워지면 벽이 한 칸 비스듬한 보통 STL이라 벽마다 다르다', () => {
    const b = save(work(-5), S, 47);
    new Uint8Array(b).fill(0, 0, 80);
    const r = compare(work(-5), b, { stock: S });
    expect([r.places.length > 0, r.doubts.includes(OWN)]).toEqual([true, false]);
  });
});
