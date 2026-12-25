/**
 * 613차: 공구가 바이스 · 클램프 · 고정구에 닿는 줄(src/sim/fixture.ts).
 *
 * 소재는 100 × 60 × 20(X 0 ~ 100, Y 0 ~ 60, Z −20 ~ 0). 클램프는 왼쪽 가장자리에 걸친 막대(X −20 ~ 15, Y 20 ~ 40, 윗면 Z 12), 조는 앞쪽(Y −18 ~ 0, X −26 ~ 126, 윗면 Z −10)이다.
 * 답은 저마다의 줄에 적은 손셈이다. 무작위로 지은 것과 잘게 나눠 본 답의 견줌은 README 개발 613차 문단에 적었다(저장소 밖).
 */
import { describe, expect, it } from 'vitest';
import { invertAffine } from '../src/affine';
import { parseForView } from '../src/app/payload';
import { boxMesh, fixtureHits, type FixturePiece, type FixtureRow, type FixtureView } from '../src/sim/fixture';
import type { SimBox } from '../src/sim/setup';
import type { SimTool } from '../src/sim/tool';

const CLAMP: SimBox = { min: [-20, 20, 0], max: [15, 40, 12] };
const JAW: SimBox = { min: [-26, -18, -54], max: [126, 0, -10] };
const WALL: SimBox = { min: [40, 20, 0], max: [60, 40, 12] };
const FLAT: SimTool = { kind: 'flat', diameter: 10, corner: 0, angle: 118 };
const box = (b: SimBox, item = 0, of = 0, frame: Float64Array | null = null): FixturePiece => ({ item, box: b, of, frame });

interface Look {
  tool?: Partial<SimTool>;
  clear?: number;
  views?: FixtureView[];
  name?: string;
}
function hits(text: string, pieces: FixturePiece[], { tool = {}, clear = 0, views, name = 'a.nc' }: Look = {}): { rows: FixtureRow[]; high: number } {
  const nc = parseForView(name, new TextEncoder().encode(text)).nc!;
  const { moves: m, arcs } = nc;
  const it = fixtureHits({
    moves: { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: arcs.center, arcPlane: arcs.plane, arcSweep: arcs.sweep },
    line: m.line,
    faces: views ? nc.faces! : null,
    views: views ?? [{ id: 0, back: null, pieces: pieces.map((_, k) => k) }],
    pieces,
    tools: [],
    defaultTool: { ...FLAT, ...tool },
    tol: 0.01,
    clear,
  });
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}
const r3 = (v: number): number => Math.round(v * 1000) / 1000;
/** [줄, 덩이, 고정구, 깊이, 옆으로] 또는 가까우면 [줄, 덩이, 고정구, '틈', 틈] */
const says = (l: FixtureRow[]): unknown[] => l.map((r) => [r.line + 1, r.part, r.item, ...(r.touch ? [r3(r.depth), r3(r.side)] : ['틈', r3(r.gap)])]);
const head = 'G21 G90 G17 G54\nT1 M6\n';

describe('공구가 고정구에 닿는 줄', () => {
  it.each<[string, string, FixturePiece[], Look, unknown[]]>([
    ['안전 높이가 낮은 급속이 클램프를 지난다', 'G0 X50 Y30 Z5\nX-40\n', [box(CLAMP)], {}, [[4, 0, 0, 7, 0]]],
    ['클램프보다 높이 지나면 닿지 않는다', 'G0 X50 Y30 Z15\nX-40\n', [box(CLAMP)], { clear: 1 }, []],
    ['여유보다 가까이 지나면 틈을 말한다', 'G0 X50 Y30 Z12.4\nX-40\n', [box(CLAMP)], { clear: 1 }, [[4, 0, 0, '틈', 0.4]]],
    ['긴 급속 하나가 얇은 클램프를 지난다', 'G0 X-900 Y30 Z5\nX2000\n', [box({ min: [50, 20, 0], max: [50.4, 40, 12] })], {}, [[4, 0, 0, 7, 0]]],
    ['윤곽이 조를 옆에서 물고 간다: 비켜야 할 폭', 'G0 X-40 Y4.7 Z5\nG1 Z-15 F500\nX140\n', [box(JAW)], {}, [[5, 0, 0, 5, 0.3]]],
    ['조의 면에 꼭 맞닿은 윤곽은 닿은 것이 아니다', 'G0 X-40 Y5 Z5\nG1 Z-15 F500\nX140\n', [box(JAW)], {}, []],
    ['맞닿은 것도 여유를 두면 틈 0이다', 'G0 X-40 Y5 Z5\nG1 Z-15 F500\nX140\n', [box(JAW)], { clear: 1 }, [[5, 0, 0, '틈', 0]]],
    ['조 위로 돌아가는 윤곽은 조의 윗면보다 낮을 때만', 'G0 X-40 Y-5 Z5\nG1 Z-9 F500\nX50\nZ-12\nX140\n', [box(JAW)], {}, [[6, 0, 0, 2, 0], [7, 0, 0, 2, 0]]],
    ['날은 지나가도 짧은 공구의 홀더가 클램프에', 'G0 X30 Y30 Z20\nG1 Z-5 F500\n', [box(CLAMP)], { tool: { holderAt: 15, holderDia: 40 } }, [[4, 2, 0, 2, 5]]],
    ['날보다 굵은 자루', 'G0 X22 Y30 Z20\nG1 Z-5 F500\n', [box(CLAMP)], { tool: { fluteLen: 8, shankDia: 16 } }, [[4, 1, 0, 9, 1]]],
    ['구멍 사이를 R점 높이로 건너면(G99) 가운데 클램프에 닿고, 처음 높이로 돌아가면(G98) 닿지 않는다', 'G0 X20 Y30 Z20\nG99 G81 X20 Y30 Z-5 R2 F100\nX80\nG80\nG0 Z20\nG98 G81 X20 Y30 Z-5 R2 F100\nX80\nG80\n', [box(WALL)], {}, [[5, 0, 0, 10, 0]]],
    ['원호가 클램프의 옆을 스친다', 'G0 X36.5 Y30 Z5\nG2 I-10 J0 F500\n', [box(CLAMP)], {}, [[4, 0, 0, 7, 3.5]]],
    ['나선으로 내려가며', 'G0 X36.5 Y30 Z14\nG2 I-10 J0 Z6 F500\n', [box(CLAMP)], {}, [[4, 0, 0, expect.closeTo(2.94, 0), expect.any(Number)]]],
    ['볼은 둥근 만큼 비켜 간다', 'G0 X18 Y30 Z20\nG1 Z8 F500\n', [box(CLAMP)], { tool: { kind: 'ball', corner: 5 } }, [[4, 0, 0, 3, r3(Math.sqrt(24) - 3)]]],
    ['드릴 끝은 뾰족한 만큼', 'G0 X18 Y30 Z20\nG1 Z8 F500\n', [box(CLAMP)], { tool: { kind: 'drill', angle: 90 } }, [[4, 0, 0, 1, 1]]],
    ['비스듬히 들어가는 급속은 지나는 자리의 높이로', 'G0 X95 Y30 Z20\nX-5 Z0\n', [box(CLAMP)], {}, [[4, 0, 0, 12, 0]]],
    ['기계 좌표로 물러난 뒤 옆으로 가는 이동은 보지 않고, 거기서 내려오는 이동은 끝점으로 본다', 'G0 X50 Y30 Z5\nG91 G28 Z0\nG90 G0 X-5 Y30\nG43 H1 Z5\n', [box(CLAMP)], {}, [[6, 0, 0, 7, 0]]],
    ['고정구마다 따로 말한다', 'G0 X-40 Y30 Z5\nX100\n', [box(CLAMP), box(WALL, 1)], {}, [[4, 0, 0, 7, 0], [4, 0, 1, 7, 0]]],
  ])('%s', (_, body, pieces, look, want) => {
    expect(says(hits(head + body + 'M30\n', pieces, look).rows)).toEqual(want);
  });

  it('보지 못한 이동의 수, 급속인지, 닿은 자리(고정구의 윗면)를 준다. Heidenhain도 같다', () => {
    const { rows, high } = hits(`${head}G0 X50 Y30 Z5\nX-40\nG91 G28 Z0\nG90 G0 X-5 Y30\nM30\n`, [box(CLAMP)]);
    expect([rows[0]!.rapid, rows[0]!.at[2], rows[0]!.at[0] <= 15 && rows[0]!.at[0] >= -20, high]).toEqual([true, 12, true, 1]);
    const text = '0 BEGIN PGM A MM\n1 BLK FORM 0.1 Z X+0 Y+0 Z-20\n2 BLK FORM 0.2 X+100 Y+60 Z+0\n3 TOOL CALL 1 Z S1000\n4 L X+50 Y+30 Z+5 R0 FMAX M3\n5 L X-40 F500\n6 L X+50 FMAX M2\n7 END PGM A MM\n';
    expect(hits(text, [box(CLAMP)], { name: 'a.h' }).rows.map((r) => [r.line, r.rapid, r3(r.depth)])).toEqual([[5, false, 7], [6, true, 7]]);
  });

  it('다른 면에서 깎을 때: 90도로 돌려 본 조는 그대로 상자로 보고, 물려 있지 않다고 한 면은 보지 않는다', () => {
    // +X면(면의 X = 화면의 Y, 면의 Y = 화면의 Z + 10, 면의 Z = 화면의 X − 100)에서 조(Y ≤ 0, Z ≤ −10)의 안쪽을 깎는다: 조의 끝 X 126은 면의 Z 26
    const text = `${head}G0 X50 Y30 Z50\nG68.2 X100 Y0 Z-10 I90 J90 K0\nG53.1\nG0 X30 Y-5 Z50\nG1 Z-10 F500\nX3\nX30\nG0 Z50\nG69\nG0 A0 B0 C0\nM30\n`;
    const nc = parseForView('a.nc', new TextEncoder().encode(text)).nc!;
    const side = nc.faces!.list.findIndex((f) => f.frame);
    const back = invertAffine(Float64Array.from(nc.faces!.list[side]!.frame!));
    const pieces = [box(JAW)];
    expect(says(hits(text, pieces, { views: [{ id: side, back, pieces: [0] }] }).rows)).toEqual([[8, 0, 0, 36, 2], [9, 0, 0, 36, 2]]);
    expect(hits(text, pieces, { views: [{ id: 0, back: null, pieces: [0] }] }).rows).toEqual([]);
    expect(hits(text, pieces, { views: [{ id: side, back, pieces: [] }] }).rows).toEqual([]);
  });

  it('파일의 그물: 칸 하나보다 깊으면 닿음, 그 안에서 갈리면 가까움으로만 말한다. 놓치지 않는다', () => {
    const mesh = (b: SimBox): FixturePiece[] => [{ item: 0, mesh: boxMesh(b), of: 0, frame: null }];
    const go = (x: number, z: number): string => `${head}G0 X${x} Y60 Z${z}\nY0\nM30\n`;
    const [deep] = hits(go(19, 5), mesh(CLAMP)).rows;
    // 35 × 20을 1024칸으로 나눈 칸은 0.034
    expect([deep!.touch, r3(deep!.depth), deep!.slack < 0.07]).toEqual([true, 7, true]);
    expect(hits(go(19.97, 5), mesh(CLAMP)).rows.map((r) => [r.touch, r.gap])).toEqual([[false, 0]]);
    expect(hits(go(20.2, 5), mesh(CLAMP)).rows).toEqual([]);
    // 쐐기: X 0에서 0, X 40에서 20까지 오르는 비탈. X 30 ~ 40을 Z 14로 지나는 날의 오른쪽 끝(X 35 → 비탈 17.5)
    const ramp = Float64Array.from([0, 0, 0, 40, 0, 20, 40, 60, 20, 0, 0, 0, 40, 60, 20, 0, 60, 0]);
    const [slope] = hits(go(30, 14), [{ item: 0, mesh: ramp, of: 0, frame: null }]).rows;
    expect([slope!.touch, Math.abs(slope!.depth - 3.5) < 0.06]).toEqual([true, true]);
    // 비스듬히 돌려 놓은 상자도 칸으로 본다: Z축으로 45도 돌린 한 변 20의 네모는 X로 14.14까지
    const c = Math.SQRT1_2;
    const turned = [box({ min: [-10, -10, 0], max: [10, 10, 12] }, 0, 7, Float64Array.from([c, -c, 0, c, c, 0, 0, 0, 1, 0, 0, 0]))];
    const pass = (x: number): boolean[] => hits(`${head}G0 X${x} Y30 Z5\nY-30\nM30\n`, turned).rows.map((r) => r.touch);
    expect([pass(19), pass(19.3)]).toEqual([[true], []]);
  });
});
