/**
 * 647차: 선반의 첫 급속이 온 자리가 소재 안인가, 소재를 어림한 문서에서 헛걸리는 급속을 갈라 말하는가. 답은 손셈이다.
 * 무작위로 지은 프로그램을 정의에서 바로 낸 답 · 실제 소재로 깎은 답과 견준 것은 README 647차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { SimEngine, type SimMoves } from '../src/sim/engine';
import { HeightGrid, gridFor } from '../src/sim/grid';
import { looseRapid, sureBox } from '../src/sim/guess';
import { defaultStock, rapidEventRows } from '../src/sim/setup';
import { prepareTool } from '../src/sim/tool';
import { TurnEngine, type TurnHit, type TurnStock } from '../src/sim/turn';
import { turnFeeds, turnStock, turnToolRows } from '../src/sim/turn-setup';
import { sourceLine } from '../src/text';

const enc = new TextEncoder();
type Nc = NonNullable<ReturnType<typeof parseForView>['nc']>;
const read = (t: string, over: object): Nc => parseForView('a.nc', enc.encode(t), over as never).nc!;
const cut = (v: number): number => Math.round(v * 1e3) / 1e3;

/** 급속이 소재에 닿은 줄 [줄(1부터), 깊이, 어림한 소재에서만 닿음]. stock을 주지 않으면 프로그램에서 어림한다 */
function turned(text: string, stock?: TurnStock): [number, number, boolean?][] {
  const nc = read(text, { dialect: 'fanuc', lathe: true });
  const m = nc.moves;
  const rows = turnToolRows(nc, (i) => sourceLine(nc.source, i), nc.source.lineCount, {});
  const moves: SimMoves = { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep, ...(nc.entry === undefined ? {} : { entry: true }) };
  const e = new TurnEngine({ moves, speed: new Float32Array(m.count), feed: turnFeeds(m), jobs: Int32Array.of(0), threads: Int32Array.from(nc.threads ?? []), tools: rows, stock: stock ?? turnStock(nc, rows)!, guess: !stock, comp: null, tol: 0.01 }, false);
  e.advance({ move: m.count, frac: 0 });
  return e.facts.hits.filter((x: TurnHit) => x.what === 'rapid').map((x) => [(x.move < 0 ? nc.entry! : m.line[x.move]!) + 1, cut(x.depth), ...((x.loose ? [true] : []) as [boolean?])]);
}
const BAR: TurnStock = { outer: 25, inner: 0, back: -80, front: 0 };
const PIPE: TurnStock = { ...BAR, inner: 10 };
/** 공구 1의 글 아래에 at의 줄(4째 줄부터)을 두고, 조금 깎고 끝낸다 */
const lathe = (note: string, at: string, then = 'G1 W-5. F0.2\n'): string => `G21 G18\nT0101 (${note})\nG97 S800 M3\n${at}${then}M30\n`;

describe('선반의 첫 급속', () => {
  it('온 자리가 소재 안이면 그 줄을 말한다: 한 줄로 · X를 먼저 · Z를 먼저 · 기준점에서. 깊이는 가장 가까운 밖까지다', () => {
    const list = ['G0 X40. Z-10.\n', 'G0 X40.\nZ-10.\n', 'G0 Z-10.\nX40.\n', 'G28 U0. W0.\nG0 X40. Z-10.\n', 'G0 X40. Z-2.\n'];
    expect(list.map((t) => turned(lathe('OD R0.', t), BAR))).toEqual([[[4, 5]], [[5, 5]], [[5, 5]], [[5, 5]], [[4, 2]]]);
    // 노즈가 둥글면 노즈의 원이 든 만큼: 적은 자리는 가상의 날 끝이라 깊이는 같다
    expect(turned(lathe('CNMG120408', 'G0 X40. Z-10.\n'), BAR)).toEqual([[4, 5]]);
  });
  it('밖에서 다가간 것, 겉이나 앞면에 꼭 맞닿은 것, 이송으로 온 것, X나 Z를 적지 않은 것은 걸지 않는다', () => {
    const list = ['G0 X54. Z2.\n', 'G0 X50. Z-10.\n', 'G0 X20. Z0.\n', 'G0 X54. Z2.\nG1 X40. Z-10. F0.2\n', 'G0 Z-10.\n', 'G0 X40.\n'];
    expect(list.map((t) => turned(lathe('OD R0.', t), BAR))).toEqual(list.map(() => []));
  });
  it('안지름 바가 구멍 속으로 들어가는 것은 멀쩡하고, 구멍의 벽이나 막힌 봉에 들면 걸린다. 드릴과 홈 날도 같다', () => {
    expect([turned(lathe('BORING R0.', 'G0 X19. Z-10.\n'), PIPE), turned(lathe('BORING R0.', 'G0 X20. Z-10.\n'), PIPE), turned(lathe('BORING R0.', 'G0 X26. Z-10.\n'), PIPE), turned(lathe('BORING R0.', 'G0 X19. Z-10.\n'), BAR)]).toEqual([[], [], [[4, 3]], [[4, 9.5]]]);
    expect([turned(lathe('DRILL_10', 'G0 X0. Z-4.\n'), BAR), turned(lathe('DRILL_10', 'G0 X0. Z-4.\n'), PIPE), turned(lathe('DRILL_10', 'G0 X0. Z3.\n'), BAR), turned(lathe('GROOVE W3.0', 'G0 X48. Z-10.\n'), BAR), turned(lathe('GROOVE W3.0', 'G0 X52. Z-10.\n'), BAR)]).toEqual([[[4, 4]], [], [], [[4, 1]], []]);
  });
  it('나사로 시작하는 프로그램도 그 앞의 급속을 본다', () => {
    expect([turned(lathe('THREAD R0.', 'G0 X46. Z-8.\n', 'G32 W-10. F1.5\n'), BAR), turned(lathe('THREAD R0.', 'G0 X54. Z5.\n', 'G92 X49. Z-20. F1.5\n'), BAR)]).toEqual([[[4, 2]], []]);
  });
});

describe('선반의 어림한 소재', () => {
  /** 바깥을 X50까지 깎는 공구. 봉은 적어도 X50이다 */
  const pass = 'G1 X50. F0.2\nG1 Z-30.\nG0 X60.\nZ2.\nM5\n';
  it('봉이 더 가늘면 닿지 않을 급속은 확실하지 않다고 한다', () => {
    // 홈만 있는 프로그램: 둘째 홈이 X60에서 시작해 봉을 X60으로 어림한다. X52로 온 것은 봉이 X50이면 멀쩡하다
    const two = lathe('GROOVE W3.0', 'G0 X52. Z-10.\n', 'G1 X40. F0.1\nG0 X60.\nZ-20.\nG1 X40.\nG0 X60.\n');
    expect([turned(two), turned(two, BAR), turned(two, { ...BAR, outer: 30 })]).toEqual([[[4, 4, true]], [], [[4, 4]]]);
  });
  it('겉모습이 같은 진짜는 그대로 말한다: 깎은 겉보다 안쪽 · 홈의 바닥보다 안쪽 · 앞면을 깎은 봉의 드릴 · 넓힌 구멍의 벽', () => {
    const od = (first: string): string => lathe('OD R0.', first, `G1 W-1. F0.2\nG0 X60.\nZ2.\n${pass}`);
    const groove = lathe('GROOVE W3.0', 'G0 X38. Z-10.\n', 'G1 X36. F0.1\nG0 X60.\nZ-20.\nG1 X40.\nG0 X60.\n');
    const drill = `G21 G18\nT0101 (DRILL_10)\nS800 M3\nG0 X0. Z-4.\nG1 Z-20. F0.1\nG0 Z5.\nT0202 (OD R0.)\nG0 X54. Z0.\nG1 X-1. F0.2\nG0 X60. Z2.\n${pass}M30\n`;
    const bore = 'G21 G18\nT0101 (BORING R0.)\nS800 M3\nG0 X20. Z2.\nG1 Z-30. F0.2\nG0 X19.\nZ2.\nX26.\nG0 Z-10.\nG1 Z-30. F0.2\nG0 X19.\nZ2.\nM30\n';
    expect([turned(od('G0 X40. Z-10.\n')).map(([l, , x]) => [l, x]), turned(groove).map(([l, , x]) => [l, x]), turned(drill).flatMap(([l, , x]) => (x ? [] : [[l, x]])), turned(bore).map(([l, , x]) => [l, x])]).toEqual([[[4, undefined]], [[4, undefined]], [[4, undefined]], [[9, undefined]]]);
  });
  it('구멍 속에서 시작하는 안지름 바는 봉이 처음부터 관인 것으로 본다', () => {
    const nc = (t: string): TurnStock => ((p) => turnStock(p, turnToolRows(p, (i) => sourceLine(p.source, i), p.source.lineCount, {}))!)(read(t, { dialect: 'fanuc', lathe: true }));
    const inside = (first: string): string => lathe('BORING R0.', first, 'G1 X24. F0.2\nG1 Z-30.\nG0 X19.\nZ2.\n');
    expect([nc(inside('G0 X20. Z-10.\n')).inner, nc(inside('G28 U0. W0.\nG0 X20. Z-10.\n')).inner, turned(inside('G0 X20. Z-10.\n'))]).toEqual([10, 10, []]);
  });
});

describe('밀링의 어림한 소재', () => {
  const HEAD = 'G21 G17 G90 G54\nT1 M6\nS1000 M3\n';
  /** 지름 10으로 100 × 60의 바깥을 도는 길. 시작 자리는 소재의 왼쪽 밖 */
  const RING = 'G1 X-5. Y-5. F200.\nX105.\nY65.\nX-5.\nY-20.\nG0 Z50.\n';
  const OUT = 'G0 X-20. Y-5.\nG43 H1 Z5.\nG0 Z-3.\n';
  /** [지나는 줄, 확실하지 않은 줄](1부터) */
  const look = (body: string): [number[], number[]] => {
    const nc = read(`${HEAD}${body}M30\n`, { dialect: 'fanuc', lathe: false });
    const { moves: m, arcs } = nc;
    const base = { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: arcs.center, arcPlane: arcs.plane, arcSweep: arcs.sweep, entry: nc.entry !== undefined };
    const moves: SimMoves = { ...base, guess: sureBox(base, () => 5) };
    const box = defaultStock({ cutBounds: nc.cutBounds!, units: 'mm', moves: m }, 5)!;
    const e = new SimEngine(moves, new HeightGrid(gridFor(box, 200)), () => prepareTool({ kind: 'flat', diameter: 10, corner: 0, angle: 118 }));
    e.advance({ move: m.count, frac: 0 });
    const got = rapidEventRows(e.events, m.line, [], undefined, Infinity, nc.entry, (i) => e.loose.includes(i) || looseRapid(moves, i, 5, box.max[2], 0.01));
    // 확실하지 않은 것만 있으면 급속의 색으로 칠하지 않는다
    expect(e.grid.mark.some((v) => v === 1)).toBe(got.rows.length > 0);
    return [got.rows.map((r) => r.line + 1), got.loose.map((r) => r.line + 1)];
  };
  it('소재 옆으로 내려와 들어가는 급속은 확실하지 않다고 한다: 둘레의 시작 · 한쪽이 열린 홈 · 층마다 되돌아온 것', () => {
    expect(look(OUT + RING)).toEqual([[], [6]]);
    expect(look('G0 X-9. Y30.\nG43 H1 Z5.\nG0 Z-3.\nG1 X50. F200.\nG0 Z50.\n')).toEqual([[], [6]]);
    expect(look(`${OUT}${RING}${OUT.replace('Z-3.', 'Z-6.')}${RING}`)).toEqual([[], [6, 15]]);
    // 파일의 첫 급속이 낮은 데로 온 것도 갈라 말한다
    expect(look(`G0 X-20. Y-5.\nG43 H1 Z-3.\n${RING}`)).toEqual([[], [5]]);
  });
  it('655차: ㄱ자로 꺾어 들어온 길의 꺾인 자리는 소재가 아니다. 길이 부품을 지나도 거기 살이 이미 깎여 나갔으면 확실하지 않다고 한다', () => {
    const CORNER = 'G0 X-20. Y-20.\nG43 H1 Z5.\nG0 Z-1.\nG1 X-5. F200.\nY-5.\nX105.\nY65.\nX-5.\nY-20.\nG0 Z50.\n';
    // 꺾인 자리(X-5 Y-20) 곁의 급속: 전에는 Y-10까지를 틀림없는 소재로 보았다
    expect(look(`${CORNER}G0 X-20. Y-12.\nZ-1.\nX120.\nG0 Z50.\n`)[0]).toEqual([]);
    // 윗면을 Z-1까지 걷은 뒤 Z-0.5로 부품 위를 지난다. 어림한 소재에서 걷지 않은 것은 부품의 밖뿐이다
    const face = [5, 11, 17, 23, 29, 35, 41, 47, 53, 59].map((y, k) => `G1 X${k % 2 ? -12 : 112}. Y${y}. F200.\n${k < 9 ? `Y${y + 6}.\n` : ''}`).join('');
    const over = (z: number): string => `G0 X-12. Y5.\nG43 H1 Z5.\nG0 Z-1.\n${face}G0 Z50.\n${CORNER}G0 X50. Y-30.\nG0 Z${z}\nY90.\nG0 Z50.\n`;
    const line = 4 + over(0).split('\n').indexOf('Y90.');
    const [low, high] = [look(over(-3)), look(over(-0.5))];
    expect([low[0].includes(line), high[0].includes(line), high[1].includes(line)]).toEqual([true, false, true]);
  });
  it('655차: 앞의 급속이 어림한 바닥까지 걷은 길을 더 깊이 지나도 적는다(실제 소재가 더 두꺼우면 거기서 부딪힌다). 바닥보다 얕으면 말하지 않는다', () => {
    const pass = (z: number): string => `G0 X30. Y30.\nG43 H1 Z${z}\nG0 X70.\nG0 Z50.\n`;
    const pocket = 'G0 X50. Y30.\nG43 H1 Z5.\nG1 Z-1. F90.\nG1 X80. F200.\nY55.\nX20.\nY5.\nX80.\nY30.\nG0 Z50.\n';
    // 깎은 데가 Z-1까지라 어림한 바닥은 Z-3이다. 첫 급속(5 · 6줄)이 바닥까지 걷고, 둘째(9 · 10줄)는 Z-6으로 간다
    expect(look(`${pass(-3)}${pass(-6)}${pocket}`)).toEqual([[5, 6], [9, 10]]);
    expect(look(`${pass(-3)}${pass(-3)}${pocket}`)).toEqual([[5, 6], []]);
  });
  it('겉모습이 같은 진짜는 그대로 말한다: 부품을 가로지름 · 부품 위에서 내려감 · 구멍 자리로 내려감 · 포켓의 가운데로 내려감', () => {
    const list = [
      `${OUT}${RING}G0 X50. Y80.\nZ-3.\nY-20.\nG0 Z50.\n`,
      `${OUT}${RING}G0 X50. Y30.\nZ-3.\nG1 X60. F200.\nG0 Z50.\n`,
      `${OUT}${RING}G0 X20. Y20.\nG98 G81 Z-10. R2. F90.\nX80. Y40.\nG80\nG0 X50. Y30.\nG0 Z-2.\nG0 Z50.\n`,
      'G0 X50. Y30.\nG43 H1 Z5.\nG0 Z-3.\nG1 X70. F200.\nY45.\nX30.\nY15.\nX70.\nY30.\nG0 Z50.\n',
    ];
    expect(list.map((t) => look(t)[0])).toEqual([[15], [14], [18], [6]]);
  });
});
