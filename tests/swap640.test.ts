/**
 * 640차: 공구를 다른 것으로 바꿨을 때의 셈(src/swap.ts)과 값을 고친 새 글(src/swap-feeds.ts — 641차부터 프로그램이 적은 보정 값과 드릴의 깊이도). 답은 모두 손셈이다.
 * 무작위 가공을 손으로 푼 식과 견준 것은 README 640차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { holeTools } from '../src/holes';
import { gridFor } from '../src/sim/grid';
import { lengthOf } from '../src/sim/load';
import { simToolRows, usedTools } from '../src/sim/setup';
import { compareShapes } from '../src/sim/shape';
import { prepareTool } from '../src/sim/tool';
import { compPlan, viaOf, type CompAs, type CompPlan } from '../src/sim/via';
import { condsOf, firstLook, judgeSwap, opsOf, placesOf, prepareSwap, shiftPlan, simOf, tipOf, toolGap, wasOf, type OwnTool, type SwapAnswer, type SwapFacts } from '../src/swap';
import { makeSpeeds, sameButSpeed, type SwapMore } from '../src/swap-feeds';
import { sourceLine } from '../src/text';

const run = <T>(g: Generator<unknown, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const own = (o: Partial<OwnTool>): OwnTool => ({ name: '', kind: 'flat', dia: 10, corner: null, angle: null, teeth: 4, flute: 50, shank: null, reach: 60, holder: null, pitch: null, ...o });
const read = (text: string, name = 'a.nc') => parseForView(name, new TextEncoder().encode(text), { ...(name.endsWith('.h') ? {} : { dialect: 'fanuc' }), steps: true } as never).nc!;
interface Got {
  answer: SwapAnswer;
  facts: SwapFacts;
  /** 자리마다 [더 깎았나, 크기, 줄] */
  gaps: [boolean, number, number][];
  /** 더 파이는 안쪽 귀마다 [크기, 줄] */
  nooks: [number, number][];
  codes: string[];
  ops: string[];
}
/** 프로그램의 T1을 own으로 바꾼다. 소재는 60 × 40, 깊이 20 */
function swap(text: string, o: OwnTool, as: CompAs | null = null, name = 'a.nc'): Got {
  const nc = read(text, name);
  const m = nc.moves;
  const rows = simToolRows({ tools: nc.tools, units: nc.units, used: usedTools(m.tool, m.count), lineAt: (i) => sourceLine(nc.source, i), lineCount: nc.source.lineCount }, {});
  const was = wasOf(rows.find((r) => r.number === 1)!, holeTools(nc, rows, () => undefined).get(1), false, false);
  const plan = nc.compRuns?.length ? compPlan(nc, { tool: () => ({ radius: was.tool.diameter / 2, kind: 'flat', sure: true }), machine: () => null, as }) : null;
  const moves = { count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep };
  const facts: SwapFacts = { places: [], need: { flute: 5, reach: null, most: 5 }, dials: [], lost: -1, warnings: [], corners: [], unseen: 0, miter: 0 };
  if (firstLook(was, o, false).carve) {
    const r = prepareSwap({ nc, comp: plan && { plan, via: null, warnings: [], ...viaOf(nc, plan) }, number: 1, tool: was.tool, next: simOf(o, false), tol: 0.0127, moves, spec: gridFor({ min: [0, 0, -20], max: [60, 40, 0] }, 60), tools: rows.map((x) => ({ number: x.number, tool: x.tool })), defaultTool: was.tool });
    Object.assign(facts, { places: run(placesOf(r.sides, run(compareShapes(r.sides.input)).result.places)), dials: r.dials, lost: r.lost, warnings: r.warnings, miter: r.miter, corners: r.sides.corners ? run(placesOf(r.sides.corners, run(compareShapes(r.sides.corners.input)).result.places)) : [] });
  }
  const len = (i: number): number => lengthOf(moves, i);
  const answer = judgeSwap(was, o, facts, condsOf(m, was, { dia: o.dia!, teeth: o.teeth }, null, false, len), false);
  return { answer, facts, gaps: facts.places.map((p) => [p.more, Number(p.gap.toFixed(4)), m.line[p.move]! + 1]), nooks: facts.corners.map((p) => [Number(p.gap.toFixed(4)), m.line[p.move]! + 1]), codes: [...answer.no, ...answer.ask, ...answer.change].map((x) => x.code), ops: opsOf(moves, 1, plan, [], len).map((x) => (x.lost ? '모름' : x.dial ? '보정' : x.plain ? '가운데' : '구멍')) };
}
const HEAD = 'G21 G90 G17 G54 G40\nT1 M6 (T1 D10 END MILL 4 FLUTE)\nS1000 M3\n';
const SLOT = `${HEAD}G0 X15. Y20. Z5.\nG1 Z-5. F200\nX45. F400\nG0 Z5.\nM30\n`;
/** 40 × 20 주머니를 비우고, 윤곽을 보정으로 */
const POCKET = `${HEAD}G0 X30. Y20. Z5.\nG1 Z-5. F400\nX16.\nY16.\nX44.\nY24.\nX16.\nY20.\nX30.\nG41 D1 G1 X30. Y10.\nX50.\nY30.\nX10.\nY10.\nX30.\nG40 Y20.\nG0 Z5.\nM30\n`;
const ROOT = Math.SQRT2 - 1;

describe('깎은 모양', () => {
  it('공구의 가운데 길이 적힌 홈은 벽이 반지름의 차이만큼 어긋나고, 같은 공구면 그대로 쓴다', () => {
    expect([swap(SLOT, own({ dia: 8 })), swap(SLOT, own({ dia: 12 }))].map((x) => [x.answer.state, x.gaps, x.ops])).toEqual([['no', [[false, 1, 6]], ['가운데']], ['no', [[true, 1, 6]], ['가운데']]]);
    expect([swap(SLOT, own({})).answer, swap(SLOT, own({ dia: 10.02 })).codes]).toEqual([{ state: 'ok', no: [], ask: [], change: [], note: [] }, ['speed']]);
  });
  it('코너 R이 다르면 바닥과 벽 사이가, 볼이면 홈의 바닥이 남는다', () => {
    expect([swap(SLOT, own({ kind: 'bull', corner: 1 })).gaps, swap(SLOT, own({ kind: 'ball' })).gaps]).toEqual([[[false, Number(ROOT.toFixed(4)), 6]], [[false, Number((5 * ROOT).toFixed(4)), 6]]]);
  });
  it('보정을 켠 윤곽: 굵은 공구는 귀에 살이 남고, 가는 공구는 보정 값을 바꾸면 쓸 수 있다', () => {
    const [thick, thin] = [swap(POCKET, own({ dia: 12 }), 'outline'), swap(POCKET, own({ dia: 8 }), 'outline')];
    expect([thick.answer.state, thick.gaps.map((g) => g.slice(0, 2))]).toEqual(['no', Array.from({ length: 4 }, () => [false, Number(ROOT.toFixed(4))])]);
    expect([thin.answer.state, thin.codes, thin.gaps, thin.facts.dials.map((x) => [x.where, x.slot, x.from, x.to])]).toEqual(['change', ['dial', 'speed'], [], [['machine', 'D1', 5, 4]]]);
  });
  it('가는 공구가 안쪽 귀를 더 파는 것은 쓸 수 없는 까닭은 아니지만, 수와 크기와 줄을 늘 말한다', () => {
    const [thin, thick, same] = [8, 12, 10].map((dia) => swap(POCKET, own({ dia }), 'outline')) as [Got, Got, Got];
    // 귀마다 (5 − 4)(√2 − 1). 귀를 이루는 두 줄 가운데 하나
    expect([thin.answer.state, thin.answer.note, thin.nooks.map((x) => x[0])]).toEqual(['change', [{ code: 'inside', v: [4, 5, 4, expect.closeTo(ROOT, 4)] }], Array.from({ length: 4 }, () => Number(ROOT.toFixed(4)))]);
    expect(thin.nooks.map((x) => x[1]).sort((a, b) => a - b).every((l, k) => l === 15 + k || l === 14 + k)).toBe(true);
    expect([thick, same].map((x) => [x.answer.note, x.nooks])).toEqual([[[], []], [[], []]]);
    // 보정 값을 모르면 재지 않고, 켜지 않은 길에는 없다
    expect([swap(POCKET, own({ dia: 8 })), swap(SLOT, own({ dia: 8 }))].map((x) => x.answer.note)).toEqual([[], []]);
  });
  it('보정을 켠 윤곽에서도 바닥 귀(코너 R)가 달라지면 어긋난 데이고, 두 반지름을 말한다', () => {
    const bull = POCKET.replace('END MILL', 'BULL NOSE CR=1.');
    // 가늘어지면서 R1이 없어지는 것을 윤곽 안이라고 넘기지 않는다
    const x = swap(bull, own({ dia: 8 }), 'outline');
    expect([x.answer.state, x.gaps.map((g) => g.slice(0, 2)), x.answer.note.map((q) => [q.code, ...q.v.slice(0, 2)])]).toEqual(['no', [[true, Number(ROOT.toFixed(4))]], [['inside', 4, 5], ['floor', 1, 0]]]);
    expect([swap(SLOT, own({ kind: 'ball' })).answer.note, swap(bull, own({ kind: 'bull', corner: 1 }), 'outline').answer]).toEqual([[{ code: 'floor', v: [0, 5] }], { state: 'ok', no: [], ask: [], change: [], note: [] }]);
  });
  it('V날의 보정 값과 회전수는 공구의 굵기와 상관없다: 끝각이 같으면 굵어도 그대로 쓴다', () => {
    const vee = 'G21 G90 G17 G54 G40\nT1 M6 (T1 D10 CHAMFER MILL 90DEG 4 FLUTE)\nS1000 M3\nG0 X30. Y-8. Z5.\nG1 Z-3. F400\nG42 D1 G1 X30. Y5.\nX55.\nY35.\nX5.\nY5.\nX30.\nG40 Y-8.\nG0 Z5.\nM30\n';
    expect([12, 8].map((dia) => swap(vee, own({ kind: 'cone', dia, angle: 90 }), 'outline').answer)).toEqual(Array.from({ length: 2 }, () => ({ state: 'ok', no: [], ask: [], change: [], note: [] })));
  });
  it('보정으로 한쪽 벽을 따라가다 맞은편 벽을 파는 것과, 원호보다 굵은 공구를 놓치지 않는다', () => {
    const narrow = `${HEAD}G0 X20. Y20. Z5.\nG1 Z-5. F400\nG41 D1 G1 X20. Y14.\nX40.\nY26.\nX20.\nG40 Y20.\nG0 Z5.\nM30\n`;
    // 폭 12의 홈에 Ø15: 3 mm
    expect(swap(narrow, own({ dia: 15 }), 'outline').gaps[0]!.slice(0, 2)).toEqual([true, 3]);
    const round = POCKET.replace('X50.\nY30.', 'X44.\nG3 X50. Y16. I0 J6.\nG1 Y30.');
    expect([swap(round, own({ dia: 14 }), 'outline').codes.includes('alarm'), swap(round, own({ dia: 9 }), 'outline').codes]).toEqual([true, ['dial', 'speed']]);
  });
  it('보정 값을 모르는 길은 써도 된다고도, 못 쓴다고도 하지 않는다', () => {
    // 보정으로 걷어 낼 데까지 살이 남는다고 하지 않는다
    const x = swap(POCKET, own({ dia: 8 }));
    expect([x.answer.state, x.codes, x.answer.no, x.ops]).toEqual(['ask', ['comp', 'speed'], [], ['모름']]);
  });
  it('이미 옮겨 낸 길에 음수의 보정을 넣으면 귀를 도는 법이 기계마다 달라 모른다고 한다', () => {
    // 안쪽 귀 넷: 0.5 × (√2 − 1)을 더 팔 수 있다
    const x = swap(POCKET, own({ dia: 9 }), 'center');
    expect([x.answer.state === 'ok' || x.answer.state === 'change', x.answer.ask, x.facts.dials.map((q) => [q.from, q.to])]).toEqual([false, [{ code: 'miter', v: [expect.closeTo(0.5 * ROOT, 9)] }], [[0, -0.5]]]);
  });
  it('뒤의 공구가 걷어 내는 데는 어긋난 데가 아니고, 하이덴하인은 공구 표의 반지름을 바꾼다', () => {
    expect(swap(SLOT.replace('G0 Z5.\nM30', 'G0 Z5.\nT2 M6 (T2 D16 END MILL)\nS800 M3\nG0 X12. Y20.\nG1 Z-5. F300\nX48.\nG0 Z5.\nM30'), own({ dia: 12 })).gaps).toEqual([]);
    const h = 'BEGIN PGM A MM\nTOOL CALL 1 Z S1000 ; D10 END MILL 4 FLUTE\nL X+30 Y+20 Z+5 R0 FMAX M3\nL Z-5 F400\nL X+30 Y+14 RL\nL X+40\nL Y+26\nL X+20\nL Y+14\nL X+30\nL Y+20 R0\nL Z+5 R0 FMAX M30\nEND PGM A MM\n';
    expect(swap(h, own({ dia: 8 }), null, 'a.h').facts.dials.map((x) => [x.where, x.from, x.to])).toEqual([['table', 5, 4]]);
  });
});

it('날까지의 거리: 평 · 코너 R · 볼 · 원뿔', () => {
  const t = (kind: 'flat' | 'bull' | 'ball' | 'drill', corner = 0) => prepareTool({ kind, diameter: 10, corner, angle: 90 });
  expect([toolGap(t('flat'), 8, -4), toolGap(t('flat'), 3, 1), toolGap(t('bull', 2), 5, 0), toolGap(t('ball', 5), 5, 0), toolGap(t('drill'), 3, 1), toolGap(t('drill'), 7, 9), toolGap(t('drill'), 0, -2)]).toEqual([5, 0, 2 * ROOT, 5 * ROOT, Math.SQRT2, 2, 2].map((v) => expect.closeTo(v, 9)));
});

it('끝자리만 다른 보정 값은 한 줄로 묶는다', () => {
  // 여섯째 자리로 반올림하면 갈리는 두 값
  const step = (radius: number, line: number): CompPlan['steps'][0] => ({ run: { first: line, end: line + 1, line, slot: 'D1' }, tool: 1, radius, why: 'machine' }) as never;
  expect(shiftPlan({ steps: [step(5.0000004, 3), step(5.0000006, 9), step(4.9, 12)], convex: -1, concave: -1 }, 1, -1, false).dials.map((x) => [x.line, x.from])).toEqual([[3, 5.0000004], [12, 4.9]]);
  // 다른 공구도 쓰는 칸이면 그렇다고 한다
  expect([1, 2].map((tool) => shiftPlan({ steps: [step(5, 3), { ...step(3, 20), tool: 2 }], convex: -1, concave: -1 }, tool, -1, false).dials[0]!.shared)).toEqual([true, true]);
});

describe('구멍을 내는 공구', () => {
  const drill = (name: string, cycle = 'G81 X20. Y20. Z-10. R2. F120') => `G21 G90 G17 G54\nT1 M6 (T1 ${name})\nS500 M3\nG0 X20. Y20. Z5.\n${cycle}\nG80\nM30\n`;
  it('지름이 다르면 쓸 수 없고, 끝각만 다르면 온 지름의 깊이가 같게 Z를 고친다', () => {
    // 끝의 높이: 5 ÷ tan 59° = 3.00430, 5 ÷ tan 70° = 1.81985
    const [other, blunt] = [swap(drill('D10 DRILL 118DEG'), own({ kind: 'drill', dia: 9.8, angle: 118 })), swap(drill('D10 DRILL 118DEG'), own({ kind: 'drill', angle: 140 }))];
    expect([other.answer.state, other.answer.no, blunt.answer.state, blunt.answer.change]).toEqual(['no', [{ code: 'hole', v: [10, 9.8] }], 'change', [{ code: 'depth', v: [expect.closeTo(1.81985 - 3.0043, 4), 118, 140] }]]);
    // 끝각을 적지 않은 드릴은 118도라고 믿지 않는다
    expect([swap(drill('D10 DRILL'), own({ kind: 'drill', angle: 118 })).answer.ask, swap(drill('D10 DRILL 118DEG'), own({ kind: 'flat' })).codes]).toEqual([[{ code: 'wasAngle', v: [118] }], ['family']]);
  });
  it('탭은 피치까지 같아야 한다', () => {
    const tap = drill('M8X1.25 TAP', 'G95 G84 X20. Y20. Z-10. R2. F1.25');
    expect([1.25, 1, null].map((pitch) => swap(tap, own({ kind: 'tap', dia: 8, pitch, teeth: null })).codes)).toEqual([[], ['pitch'], ['pitchOwn']]);
  });
  it('날 길이와 홀더 밖 길이가 모자라거나 모르면 그렇다고 한다', () => {
    const at = (o: Partial<OwnTool>) => swap(SLOT, own(o)).answer;
    expect([at({ flute: 4 }).no, at({ flute: null }).ask, at({ reach: 3 }).ask, at({ teeth: null }).ask]).toEqual([[{ code: 'short', v: [5, 4] }], [{ code: 'flute', v: [5] }], [{ code: 'holder', v: [5, 3] }], [{ code: 'teeth', v: [] }]]);
  });
});

describe('값을 고친 새 글', () => {
  const TWO = '(T1 D10 END MILL 4 FLUTE)\n(T2 D6 END MILL 2 FLUTE)\nG21 G90 G17 G54\nT1 M6\nS3000 M3\nG0 X0 Y0 Z5.\nG1 Z-1. F200\nX50. F800.\nY10.\nG0 Z5.\nT2 M6\nS5000 M3\nG0 X0 Y0\nG1 Z-1. F150\nX9.\nG0 Z5.\nM30\n';
  /** 달라진 줄, 짓지 않으면 [줄, 까닭의 앞부분] */
  const make = (text: string, dia: number, teeth: number, most: number | null = null): (string | number)[] => {
    const nc = read(text);
    const bytes = new TextEncoder().encode(text);
    const rows = simToolRows({ tools: nc.tools, units: nc.units, used: usedTools(nc.moves.tool, nc.moves.count), lineAt: (i) => sourceLine(nc.source, i), lineCount: nc.source.lineCount }, {});
    const conds = condsOf(nc.moves, wasOf(rows[0]!, undefined, false, false), { dia, teeth }, most, false, () => 1);
    const r = run(makeSpeeds(nc as never, bytes, 1, conds));
    if (!r.ok) return [r.whys[0]!.line + 1, r.whys[0]!.text.slice(0, 11)];
    const now = new TextDecoder().decode(r.made.bytes);
    expect(run(sameButSpeed(nc as never, read(now) as never, r.want))).toBeNull();
    return now.split('\n').flatMap((t, i) => (t === text.split('\n')[i] ? [] : [`${i + 1} ${t}`]));
  };
  it('절삭 속도와 날 하나의 이송을 지키고, 주축의 한도를 넘지 않는다. 다른 공구의 줄은 그대로다', () => {
    // S = 3000 × 10 ÷ 8, F = 800 ÷ (3000 × 4) × 3 × 3750
    expect([make(TWO, 8, 3), make(TWO, 8, 3, 3500), make(TWO, 10, 4)]).toEqual([['5 S3750 M3', '7 G1 Z-1. F187', '8 X50. F750.'], ['5 S3500 M3', '7 G1 Z-1. F175', '8 X50. F700.'], [0, '바꿀 값이 이 파일에']]);
  });
  it('회전당 이송에는 회전수의 비를 곱하지 않는다', () => {
    expect(make(TWO.replace('G54', 'G54 G95').replace('F200', 'F0.08').replace('F800.', 'F0.2').replace('F150', 'F0.05'), 8, 3)).toEqual(['5 S3750 M3', '7 G1 Z-1. F0.06', '8 X50. F0.15']);
  });
  it('뒤의 공구가 물려받는 F와 변수로 적은 F가 있으면 짓지 않는다', () => {
    expect([make(TWO.replace('G1 Z-1. F150', 'G1 Z-1.'), 8, 3), make(TWO.replace('F800.', 'F#101').replace('G21', '#101=800.\nG21'), 8, 3)]).toEqual([[8, '이 줄의 값을 다른 '], [9, '값을 변수나 식으로 ']]);
  });
  /** 641차: S와 F는 그대로 두고 보정 값이나 깊이만. 달라진 줄, 짓지 않으면 [줄, 까닭의 앞부분], 다시 읽어 다르면 그 까닭 */
  const deeper = (text: string, more: SwapMore, name = 'a.nc', dialect = 'fanuc'): unknown[] => {
    const load = (t: string) => parseForView(name, new TextEncoder().encode(t), { ...(name.endsWith('.h') ? {} : { dialect }), steps: true } as never).nc!;
    const nc = load(text);
    const r = run(makeSpeeds(nc as never, new TextEncoder().encode(text), 1, [], more));
    if (!r.ok) return [r.whys[0]!.line + 1, r.whys[0]!.text.slice(0, 11)];
    const now = new TextDecoder().decode(r.made.bytes);
    const bad = run(sameButSpeed(nc as never, load(now) as never, r.want));
    return bad ? ['다름', bad.line + 1] : now.split('\n').flatMap((t, i) => (t === text.split('\n')[i] ? [] : [`${i + 1} ${t}`]));
  };
  it('프로그램이 스스로 적은 보정 값을 반지름의 차이만큼 고친다. 다른 번호 · 마모 · 다른 공구가 쓰는 번호는 건드리지 않는다', () => {
    const at = (line: string): string => POCKET.replace('S1000 M3', `S1000 M3\n${line}`);
    const by = (dr: number): SwapMore => ({ dr, drop: null });
    expect([deeper(at('G10 L12 P1 R5.'), by(-1)), deeper(at('G10 L12 P1 R5.\nG10 L13 P1 R-0.02\nG10 L12 P2 R3.'), by(-0.5)), deeper(POCKET, by(-1)), deeper(at('G10 L12 P1 R#100').replace('G21', '#100=5.\nG21'), by(-1))]).toEqual([['4 G10 L12 P1 R4.'], ['4 G10 L12 P1 R4.5'], [0, '바꿀 값이 이 파일에'], [5, '보정 값을 변수나 식']]);
    const shared = `${at('G10 L12 P1 R5.').replace('M30\n', '')}T2 M6 (T2 D10 END MILL)\nS900 M3\nG0 X30. Y20.\nG1 Z-6. F300\nG41 D1 G1 X30. Y10.\nX50.\nG40 Y20.\nG0 Z5.\nM30\n`;
    expect(deeper(shared, by(-1))[1]).toBe('이 줄의 보정 값을 ');
    expect([deeper(POCKET.replace('G41 D1 G1', 'G41.1 D10. G1'), by(-1), 'a.ngc', 'linuxcnc'), deeper('G71 G90 G17 G54\n$TC_DP6[1,1]=5\nT1 D1 M6 ; D10 END MILL\nS1000 M3\nG0 X30 Y20 Z5\nG1 Z-5 F400\nG41 X30 Y10\nX50\nG40 Y20\nG0 Z5\nM30\n', by(-1.25), 'a.mpf', 'siemens'), deeper('BEGIN PGM A MM\nTOOL DEF 1 L+0 R+5\nTOOL CALL 1 Z S1000 ; D10 END MILL\nL X+30 Y+20 Z+5 R0 FMAX M3\nL Z-5 F400\nL X+30 Y+14 RL\nL X+40\nL Y+20 R0\nL Z+5 R0 FMAX M30\nEND PGM A MM\n', by(-1), 'a.h')]).toEqual([['13 G41.1 D8. G1 X30. Y10.'], ['2 $TC_DP6[1,1]=3.75'], ['2 TOOL DEF 1 L+0 R+4']]);
  });
  it('끝각이 다른 드릴은 구멍마다 바닥만 옮긴다. 쪼는 자리 · 물러나는 높이는 그대로고, 원뿔만 들어가는 구멍이 있으면 짓지 않는다', () => {
    // 5 ÷ tan 70° − 5 ÷ tan 59° = −1.18445
    const tip = (a0: number, a1: number): SwapMore => ({ dr: 0, drop: { by: tipOf(10, a1) - tipOf(10, a0), tip: tipOf(10, a0), top: 0 } });
    const G = (c: string): string => `G21 G90 G17 G54\nT1 M6 (T1 D10 DRILL 118DEG)\nS500 M3\nG0 X20. Y20. Z5.\n${c}\nG80\nM30\n`;
    expect([deeper(G('G81 X20. Y20. Z-20. R2. F120\nX40. Z-12.\nX60.'), tip(118, 140)), deeper(G('G91 G81 Z-22. R-3. F120\nX20.\nG90'), tip(118, 140)), deeper(G('G1 Z-8. F120\nG0 Z2.\nZ-7.\nG1 Z-16.\nG0 Z5.'), tip(118, 140))]).toEqual([['5 G81 X20. Y20. Z-18.816 R2. F120', '6 X40. Z-10.816'], ['5 G91 G81 Z-20.816 R-3. F120'], ['8 G1 Z-14.816']]);
    // 더 깊어져 쪼는 수가 하나 느는 것도 같은 구멍이다
    expect(deeper(G('G83 X20. Y20. Z-22.5 R2. Q5. F120').replace('118', '140'), tip(140, 118))).toEqual(['5 G83 X20. Y20. Z-23.684 R2. Q5. F120']);
    expect([deeper(G('G81 X20. Y20. Z-2.5 R2. F120'), tip(118, 140)), deeper(G('G81 X20. Y20. Z-#1 R2. F120').replace('G21', '#1=20.\nG21'), tip(118, 140)), deeper(G('G81 X20. Y20. Z-20. R2. F120\nG80\nG1 Z-5. F100\nX30.'), tip(118, 140)), deeper(G('G91 G1 Z-25. F120\nG0 Z25.\nG90'), tip(118, 140))]).toEqual([[5, '드릴 끝의 원뿔만 들'], [6, '구멍의 깊이를 변수나'], [8, '이 드릴로 옆으로도 '], ['다름', expect.any(Number)]]);
    const hole = (c: string): string => `G71 G90 G17 G54\nT1 D1 M6 ; D10 DRILL 118DEG\nS500 M3 F120\nG0 X20 Y20 Z5\n${c}\nM30\n`;
    expect([deeper(hole('CYCLE81(5,0,2,,20)'), tip(118, 140), 'a.mpf', 'siemens'), deeper(hole('MCALL CYCLE82(5,0,2,-20,,0.5)\nX20 Y20\nX40\nMCALL'), tip(118, 140), 'a.mpf', 'siemens')]).toEqual([['5 CYCLE81(5,0,2,,18.816)'], ['5 MCALL CYCLE82(5,0,2,-18.816,,0.5)']]);
  });
});
