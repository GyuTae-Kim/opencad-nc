/**
 * 599차: 옆에서 깎는 물림을 목표 모양과 견주기(src/sim/sides.ts · app/setups.ts across · app/shape-setup.ts fitOf).
 *
 * 부품은 60 × 40 × 20 판(X 0~60 · Y 0~40 · Z −20~0)이나 한 변 40인 덩어리다. 물림마다 그 면이 위로 오게 놓고, 돌린 부품의 왼쪽 앞 윗모서리를 원점으로 하는 프로그램을 적는다.
 * 앞면(−Y)을 위로 놓으면 x' = x · y' = z · z' = −y라 홈의 가운데 z −10은 y' 10이다(원점이 z −20). 부피는 모두 손으로 셈한 것이다
 */
import { describe, expect, it } from 'vitest';
import { plainText } from '../src/app/filetext';
import { parseForView } from '../src/app/payload';
import { alternate, joinWay, placed, placeOf, release, sameWay, settleIn, type Setup } from '../src/app/setups';
import { UPS, goalSetup, goalTurns, poseOf, tipped, type GoalPlace, type Pose, type ShapeDoc } from '../src/app/shape-setup';
import { MAX_GRID_NODES } from '../src/sim/grid';
import type { SimBox } from '../src/sim/setup';
import type { ShapePlace, ShapeResult } from '../src/sim/shape';
import { shapeReplies } from '../src/sim/shape-protocol';
import { along } from '../src/sim/sides';
import { boxOf, lookStl, readStl, type Stl } from '../src/sim/target';
import { binary, bored, boxes, round } from './stl-parts';

type Three = [number, number, number];
const TOOLS = '(T1 D=10. CR=0. - FLAT END MILL)\n(T2 D=4. CR=0. - FLAT END MILL)\n(T3 D=8. CR=0. - FLAT END MILL)\n';
const nc = (body: string, head = `${TOOLS}G21 G90 G17 G54\n`): ShapeDoc => {
  const r = parseForView('a.nc', new TextEncoder().encode(`%\nO1\n${head}${body}M30\n%\n`), {});
  return { nc: r.nc!, mpr: null, scene: r.scene };
};
const cut = (t: number, z: number, x0: number, y0: number, x1: number, y1: number): string => `T${t} M6\nG0 X${x0} Y${y0}\nZ50\nG1 Z${z} F200\nX${x1} Y${y1}\nG0 Z50\n`;
const hole = (t: number, z: number, x: number, y: number): string => `T${t} M6\nG0 X${x} Y${y}\nZ50\nG1 Z${z} F200\nG0 Z50\n`;
/** 소재 위를 지나기만 한다 */
const AIR = cut(1, 0, 5, 5, 6, 5);

const PLATE: [Three, Three] = [[0, 0, -20], [60, 40, 0]];
const solid = (...cuts: number[][]): Stl => readStl(binary(boxes([[0, 0, -20, 60, 40, 0, 1], ...cuts.map((c) => [...c, 0])])));
interface Turn {
  doc: ShapeDoc;
  pose: Pose;
  shift: number[];
  same?: boolean;
  across?: boolean;
}
/** STL의 축 up이 위로 오게 놓고, 돌린 상자의 구석(0 = 작은 쪽, 1 = 큰 쪽)을 원점으로 */
function facing([min, max]: [Three, Three], up: (typeof UPS)[number], doc: ShapeDoc, turn = 0, corner = [0, 0, 1]): Turn {
  const pose = { up: UPS.indexOf(up), turn };
  const m = poseOf(pose);
  const ends = [min, max].map((p) => [0, 1, 2].map((a) => m[a * 3]! * p[0] + m[a * 3 + 1]! * p[1] + m[a * 3 + 2]! * p[2]));
  const inch = doc.nc!.units === 'inch' ? 25.4 : 1;
  return { doc, pose, shift: corner.map((c, a) => 0 - (c ? Math.max(ends[0]![a]!, ends[1]![a]!) : Math.min(ends[0]![a]!, ends[1]![a]!)) / inch) };
}
const side = (...of: Parameters<typeof facing>): Turn => ({ ...facing(...of), across: true });

interface Got {
  /** 자리마다: 남은 살(+) · 파먹은 곳(−)과 본 축과 쪽, 부피, 깊이, 물림과 그 줄의 번호 */
  says: string[];
  places: ShapePlace[];
  result: ShapeResult;
  doubts: string[];
}
const r1 = (v: number): number => Math.round(v * 10) / 10 + 0;
function judge(part: Stl, top: Turn, more: Turn[], stock: [Three, Three] | null, o: { seq?: number[]; cells?: number } = {}): Got {
  const place: GoalPlace = { unit: 'mm', tol: 0.05, pose: top.pose, shift: top.shift, more, ...(o.seq ? { seq: o.seq } : {}) };
  const { turn, more: turns } = goalTurns(top.doc, place);
  const look = { ...lookStl(part, turn, MAX_GRID_NODES), ...(turns ? { more: turns.map((m) => boxOf(part, m)) } : {}) };
  const { ready } = goalSetup(top.doc, look, place, { tools: {}, stock: () => (stock ? ({ min: stock[0], max: stock[1] } as SimBox) : null), wcs: (v) => `G${54 + v}`, phone: false, cells: o.cells ?? 40 });
  if (!('input' in ready)) throw new Error(plainText(ready));
  let result!: ShapeResult;
  for (const m of shapeReplies(ready.input, part)) if (m.type === 'done') result = m.result;
  const says = result.places.map((p) => `${p.more ? '+' : '-'}${p.across === undefined ? ['위', '아래', '뚫을 곳'][p.side ?? 0] : `${'XY'[p.across]}${['+', '-', ' 뚫을 곳'][p.side!]}`} ${Math.round(p.volume)} 깊이 ${r1(p.depth)} ${p.by && ready.setups ? ready.setups[p.by[0]]!.name : '없음'}`);
  return { says, places: result.places, result, doubts: ready.doubts.map((x) => plainText(x.text)) };
}
const TOP: Turn = { doc: nc(AIR), pose: { up: 0, turn: 0 }, shift: [0, 0, 0] };
/** 옆 물림 하나로 깎은 답 */
const front = (part: Stl, body: string, top = AIR): string[] => judge(part, { ...TOP, doc: nc(top) }, [side(PLATE, '-Y', nc(body))], PLATE).says;

/** 한 변 40인 덩어리(둘레 X · Y 0~40, Z −40~0)에 Z를 따라 뚫은 반지름 4의 구멍. STL의 +X를 위로 놓고 열면 구멍은 옆에 있다 */
const CUBE: [Three, Three] = [[0, 0, -40], [40, 40, 0]];
const TUBE = readStl(binary(bored(20, 20, 20, [[4, 0], [4, -40]])));
/** 72각형의 넓이: 반지름 4인 원보다 조금 작다 */
const RING = 36 * 16 * Math.sin(Math.PI / 36);
const LEAD = facing(CUBE, '+X', nc(AIR));
const SEATED: [Three, Three] = [[0, 0, -40], [40, 40, 0]];

describe('옆에서 깎는 물림의 답은 손으로 셈한 부피와 깊이다', () => {
  it('앞면의 긴 홈: 얕은 곳과 깊은 곳과 어긋난 자리를 말한다', () => {
    // z −12 ~ −8, 깊이 6
    const part = solid([0, 0, -12, 60, 6, -8]);
    const groove = (deep: number, y = 10): string => cut(2, -deep, -5, y, 65, y);
    // 폭 4 × 40에서 둘째 길의 둥근 끝(반지름 2의 반원)만큼 뺀 것과, 그 나머지
    expect(front(part, groove(5) + cut(2, -7, 40, 10, 65, 10))).toEqual([`+Y- ${Math.round(160 - 2 * Math.PI)} 깊이 1 2번째 물림(옆)`, `-Y- ${Math.round(80 + 2 * Math.PI)} 깊이 1 2번째 물림(옆)`]);
    // 2 어긋나면 한쪽 벽에 2 × 6 × 60이 남고 건너편은 그만큼 파먹는다
    expect(front(part, groove(6, 8))).toEqual(['+Y- 720 깊이 6 2번째 물림(옆)', '-Y- 720 깊이 6 2번째 물림(옆)']);
  });

  it('옆면을 깎아 폭을 맞추기: 지나지 않은 아래 3은 뚫을 곳에 남고, 0.5 덜 깎은 면은 옆에 남는다', () => {
    const part = solid([0, 0, -20, 60, 2, 0]);
    // 지름 10으로 z −13(y' 7)과 −5(y' 15)를 지나면 y' 2 ~ 20
    const face = (z: number, y: number): string => cut(1, z, -8, y, 68, y);
    expect(front(part, face(-2, 5) + face(-2, 15))).toEqual([]);
    expect(front(part, face(-1.5, 8) + face(-1.5, 15))).toEqual(['+Y- 510 깊이 0.5 2번째 물림(옆)', '+뚫을 곳 360 깊이 3 2번째 물림(옆)']);
  });

  it('위에서 판 홈과 옆 구멍이 만나면 비운 자리를 서로 남은 살로 세지 않고, 건너편을 파먹은 것은 옆의 것이다', () => {
    // 위의 홈 y 14 ~ 18 · 깊이 10, 앞에서 거기까지 뚫은 4 × 4 구멍(z −10 ~ −6)
    const part = solid([0, 14, -10, 60, 18, 0], [28, 0, -10, 32, 14, -6]);
    const slot = cut(2, -10, -5, 16, 65, 16);
    // 둥근 날이라 네 모퉁이에 (16 − 4π) × 14가 남는다
    const corners = `+Y- ${Math.round((16 - 4 * Math.PI) * 14)} 깊이 14 2번째 물림(옆)`;
    expect(front(part, hole(2, -14, 30, 12), slot)).toEqual([corners]);
    expect(front(part, hole(2, -20, 30, 12), slot)).toEqual([corners, `-Y- ${Math.round(8 * Math.PI)} 깊이 2 2번째 물림(옆)`]);
  });

  it('네 옆면을 모두 깎으면 면마다 제 물림의 것으로 말하고, 돌림 · 원점의 구석 · 단위 · 공구 번호 · 차례를 바꿔도 같다', () => {
    // 높이 가운데(z −12 ~ −8)의 홈: 앞 3 · 뒤 2 · 왼쪽 5 · 오른쪽 4. 앞은 1 얕고 왼쪽은 1 깊다
    const part = solid([0, 0, -12, 60, 3, -8], [0, 38, -12, 60, 40, -8], [0, 0, -12, 5, 40, -8], [56, 0, -12, 60, 40, -8]);
    const all = [side(PLATE, '-Y', nc(cut(2, -2, -5, 10, 65, 10))), side(PLATE, '+Y', nc(cut(2, -2, -5, 10, 65, 10))), side(PLATE, '-X', nc(cut(2, -6, 10, -5, 10, 45))), side(PLATE, '+X', nc(cut(2, -4, 10, -5, 10, 45)))];
    // 앞에 남은 것은 두 옆 홈의 사이(x 6 ~ 56), 왼쪽에서 파먹은 것은 앞 홈 뒤의 y 3 ~ 38
    expect(judge(part, TOP, all, PLATE).says).toEqual(['+Y- 200 깊이 1 2번째 물림(옆)', '-X- 140 깊이 1 4번째 물림(옆)']);
    const inch = (t: string): string => t.replace(/([XYZ])(-?[\d.]+)/g, (_, a: string, v: string) => `${a}${(Number(v) / 25.4).toFixed(7)}`);
    const other = [
      // 180° 돌려 물리면 왼쪽 끝과 아래가 바뀐다 — 가운데를 지나는 홈은 글이 같다
      side(PLATE, '-Y', nc(cut(2, -2, -5, 10, 65, 10)), 2),
      // 원점이 오른쪽 뒤 바닥(깊이 2 = z' 38)
      side(PLATE, '+Y', nc(cut(7, 38, -65, -10, 5, -10), '(T7 D=4. CR=0. - FLAT END MILL)\nG21 G90 G17 G55\n'), 0, [1, 1, 0]),
      side(PLATE, '-X', nc(inch(cut(1, -6, 10, -5, 10, 45)), `(T1 D=${4 / 25.4} CR=0. - FLAT END MILL)\nG20 G90 G17 G54\n`)),
      // 90° 돌려 물리면 홈이 가로로 놓인다
      side(PLATE, '+X', nc(cut(2, -4, -5, 10, 45, 10)), 1),
    ];
    // 깎는 차례도 뒤집는다: 물림의 번호만 바뀐다
    const back = judge(part, TOP, other, PLATE, { seq: [4, 3, 2, 1, 0] });
    expect(back.says).toEqual(['+Y- 200 깊이 1 4번째 물림(옆)', '-X- 140 깊이 1 2번째 물림(옆)']);
  });

  it('두 옆면에서 마주 뚫은 구멍: 만나면 말이 없고, 사이가 남으면 뚫을 곳이고, 한쪽에서 2 어긋나면 반드시 다르다', () => {
    const [plus, minus] = [(z: number, x = 20): Turn => side(CUBE, '+Z', nc(hole(3, z, x, 20))), (z: number, x = 20): Turn => side(CUBE, '-Z', nc(hole(3, z, x, 20)))];
    const run = (...t: Turn[]): string[] => judge(TUBE, LEAD, t, SEATED, { cells: 24 }).says;
    expect(run(plus(-21), minus(-21))).toEqual([]);
    expect(run(plus(-18), minus(-18))).toEqual([`+X 뚫을 곳 ${Math.round(RING * 4)} 깊이 4 3번째 물림(옆)`]);
    const off = run(plus(-41, 22));
    expect(off.map((t) => t.replace(/ \d+ /, ' '))).toEqual(['-X- 깊이 40 2번째 물림(옆)', '+X 뚫을 곳 깊이 40 2번째 물림(옆)']);
  });

  it('막힌 옆 구멍을 뚫은 쪽의 물림이 없으면 같다고 하지 않고 견주지 못한 자리를 적는다', () => {
    const blind = readStl(binary(round(20, 20, 20, -40, [[0, -15], [4, -15], [4, 0]])));
    const from = (up: (typeof UPS)[number], body: string): Got => judge(blind, LEAD, [side(CUBE, up, nc(body))], SEATED, { cells: 24 });
    const seen = from('+Z', hole(3, -13, 20, 20));
    expect([seen.says, seen.result.hidden]).toEqual([[`+X- ${Math.round(RING * 2)} 깊이 2 2번째 물림(옆)`], undefined]);
    const got = from('-Z', AIR);
    expect([got.says, got.result.hidden?.at.length, got.doubts]).toEqual([[], 3, []]);
    // 연 문서의 X는 STL의 −Z다: 구멍은 X 0 ~ 15, 가운데에서 4 안
    const [x, y, z] = got.result.hidden!.at as Three;
    expect([x > 0 && x < 15, Math.hypot(y - 20, z + 20) < 4]).toEqual([true, true]);
  });
});

describe('다른 길로 셈한 답과 같다', () => {
  it('그 옆면을 위로 놓고 프로그램 하나만 견준 답(591차)과 자리 · 깊이 · 부피가 같다', () => {
    // 앞면에만 가공이 있는 부품: 긴 홈, 주머니, 가는 홈. 깊이도 자리도 조금씩 틀리고 주머니는 황삭과 정삭의 공구가 다르다
    const part = solid([0, 0, -12, 60, 6, -8], [30, 0, -7, 50, 3, -1], [4, 0, -18, 16, 9, -14]);
    const body = `${cut(2, -5.5, -5, 10, 65, 10)}${cut(1, -2, 35, 24, 45, 24)}${cut(2, -2.6, 32, 15, 48, 15)}${cut(2, -9.4, 7, 4, 14, 4)}`;
    const alone = judge(part, facing(PLATE, '-Y', nc(body)), [], [[0, 0, -40], [60, 20, 0]]);
    const listed = judge(part, TOP, [side(PLATE, '-Y', nc(body))], PLATE);
    /** 하나만 견준 좌표(x · z + 20 · −y)의 상자로. 부피는 재는 점의 수가 달라 1%까지 */
    const same = listed.places.map((p) => {
      const ends = [p.at[2], p.at[3]].map((w) => along(p.across!, p.at[0], p.at[1], w)) as [Three, Three];
      return { more: p.more, z: ends.map((q) => r1(0 - q[1])), depth: r1(p.depth), x: Math.round((p.min[1] + p.max[1]) / 2), y: Math.round((p.min[0] + p.max[0]) / 2 + 20), v: p.volume };
    });
    const flat = alone.places.map((p) => ({ more: p.more, z: [r1(p.at[2]), r1(p.at[3])], depth: r1(p.depth), x: Math.round((p.min[0] + p.max[0]) / 2), y: Math.round((p.min[1] + p.max[1]) / 2), v: p.volume }));
    const text = (list: typeof flat): string[] => list.map(({ v: _v, ...p }) => JSON.stringify(p)).sort();
    expect(flat.length).toBe(3);
    expect(text(same)).toEqual(text(flat));
    const sum = (list: typeof flat, more: boolean): number => list.reduce((n, p) => n + (p.more === more ? p.v : 0), 0);
    for (const more of [true, false]) expect(Math.abs(sum(same, more) / sum(flat, more) - 1)).toBeLessThan(0.01);
  });

  it('실제로 흔한 꼴: 큰 소재를 위아래에서 반씩 둘러 깎고 뒤에서 두께를 맞추고 옆 구멍을 낸다', () => {
    // 소재가 둘레 2 · 두께 1 크다. 앞면에 4 × 4 구멍 자리(깊이 8)
    const part = solid([20, 0, -12, 24, 8, -8]);
    const ring = (t: number, z: number, r: number, turn: (y: number) => number): string => [[-9, -r, 69, -r], [60 + r, -9, 60 + r, 49], [69, 40 + r, -9, 40 + r], [-r, 49, -r, -9]].map(([a, b, c, d]) => cut(t, z, a!, turn(b!), c!, turn(d!))).join('');
    const rough = side(PLATE, '-Y', nc(hole(2, -7.5, 22, 10)));
    // 황삭이 0.5, 정삭이 1 얕다: 구멍의 바닥에 4π × 0.5가 남는다. 모퉁이는 (16 − 4π) × 8이고 마지막으로 깎은 것은 정삭이다
    const under = (thick: number): Turn => facing(PLATE, '-Z', nc(`${ring(1, -11, 5, (y) => 40 - y)}${[2, 11, 20, 29, 38].map((y) => cut(1, thick, -8, y, 68, y)).join('')}`));
    const run = (thick: number): string[] => judge(part, { ...TOP, doc: nc(ring(1, -11, 5, (y) => y)) }, [under(thick), rough, side(PLATE, '-Y', nc(hole(2, -7, 22, 10)))], [[-2, -2, -21], [62, 42, 0]]).says;
    expect(run(0)).toEqual([`+Y- ${Math.round((16 - 4 * Math.PI) * 8 + 2 * Math.PI)} 깊이 8 4번째 물림(옆)`]);
    expect(run(0.4)[0]).toBe(`+아래 ${60 * 40 * 0.4} 깊이 0.4 2번째 물림(아래)`);
  });
});

describe('옆 물림의 목록', () => {
  const setup = (of: Partial<Setup>): Setup => ({ files: [], split: null, no: 0, title: '', job: null, doc: nc(AIR), error: null, under: false, piece: { o: [0, 0, 0], f: 1 }, pose: { up: 0, turn: 0 }, follow: false, shift: [0, 0, 0], fresh: false, ...of });
  const lead = { nc: TOP.doc.nc!, pose: TOP.pose, shift: TOP.shift };

  it('처음에는 앞면을 위로 세워 소재 윗면 가운데에 놓고, 같은 면의 것끼리만 같은 자리에 놓는다', () => {
    const [a, b, c, low] = [setup({ across: true }), setup({ across: true }), setup({ across: true }), setup({ under: true })];
    const turns = [null, a, low, b, c];
    for (const s of [a, low, b, c]) settleIn(turns, s, lead.pose);
    for (const s of [a, b, c]) expect([s.like, UPS[s.pose.up], s.pose, s.fresh]).toEqual([undefined, '-Y', tipped(lead.pose), true]);
    expect(low.like).toBe(undefined);
    // 연 문서를 어느 쪽으로 놓았든 앞면(연 문서의 −Y)이 위로 온다
    for (let up = 0; up < 6; up++) for (let turn = 0; turn < 4; turn++) {
      const [m, t] = [poseOf({ up, turn }), poseOf(tipped({ up, turn }))];
      expect(t.map((v) => v + 0)).toEqual([...m.slice(0, 3), ...m.slice(6), ...m.slice(3, 6).map((v) => 0 - v)].map((v) => v + 0));
    }
    c.pose = { up: UPS.indexOf('+X'), turn: 0 };
    [a.shift, b.shift] = [[1, 2, 3], [4, 5, 6]];
    expect([sameWay(turns, b), sameWay(turns, c), sameWay(turns, low)]).toEqual([a, undefined, undefined]);
    joinWay(turns, b, lead);
    expect([b.like, placeOf(turns, b, lead)]).toEqual([a, { pose: a.pose, shift: [1, 2, 3] }]);
    // 따라가던 것을 빼도 놓인 자리는 그대로다
    release(turns, a, lead);
    expect([b.like, b.pose, b.shift]).toEqual([undefined, a.pose, [1, 2, 3]]);
    expect(placed(turns, lead).more.map((m) => !!m.across)).toEqual([true, false, true, true]);
  });

  it('옆에서 깎는 토막은 뒤의 토막이 위인지 아래인지를 바꾸지 않는다', () => {
    const split = (move: number): Setup['split'] => ({ kind: 0, line: move, nth: 0, of: 1, move, typed: move, text: '', sure: false });
    const list = [setup({ split: split(1), follow: true, under: true }), setup({ split: split(2), across: true, side: true }), setup({ split: split(3), follow: true, under: true })];
    const turns = [null, ...list];
    alternate(turns, lead);
    expect(list.map((s) => [s.under, !!s.across])).toEqual([[true, false], [false, true], [false, false]]);
  });
});
