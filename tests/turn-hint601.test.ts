/**
 * 601차: 나누지 않고 견준 답에서 물림이 바뀐 자리 찾기(src/app/turn-hint.ts · setups.ts tryCuts).
 *
 * 부품은 597차와 같은 60 × 40 × 20 판이다. 위에 홈(y 8~12, 깊이 3), 아래에 홈(깊이 4)과 단(깊이 2)이 있어, 뒤집은 뒤의 이동을 위에서 깎으면 4 × 40 × 4 + 6 × 56 × 2에서 위의 홈과 겹친 몫을 뺀 만큼 파먹는다.
 * 답은 만든 쪽이 정한다: 뒤집은 자리의 줄과, 어느 축으로 뒤집었고 원점을 어디에 두었는지
 */
import { describe, expect, it } from 'vitest';
import { plainText } from '../src/app/filetext';
import { parseForView } from '../src/app/payload';
import { inAir, seatAll, tryCuts, trySeats, trySides, type LeadSeat } from '../src/app/setups';
import type { ShapeDoc, ShapeOptions } from '../src/app/shape-setup';
import { splitRows } from '../src/app/split';
import { seekTurns, type TurnHint } from '../src/app/turn-hint';
import { compareFlip } from '../src/sim/flip';
import { MAX_GRID_NODES } from '../src/sim/grid';
import { fitSeats } from '../src/sim/seat-fit';
import { compareShapes, type ShapeInput, type ShapeResult } from '../src/sim/shape';
import { compareSides } from '../src/sim/sides';
import { lookStl, readStl } from '../src/sim/target';
import { sourceLine } from '../src/text';
import { binary, boxes } from './stl-parts';

const PART = readStl(binary(boxes([[0, 0, -20, 60, 40, 0, 1], [0, 8, -3, 60, 12, 0, 0], [18, 0, -20, 22, 40, -16, 0], [0, 34, -20, 60, 40, -18, 0]])));
const HEAD = '(T1 D=10. CR=0. - FLAT END MILL)\n(T2 D=4. CR=0. - FLAT END MILL)\nG21 G90 G17 G54\n';
type P3 = readonly [number, number, number];
/** o = 원점을 옮긴 만큼 */
const cut = (t: number, z: number, x0: number, y0: number, x1: number, y1: number, [a, b, c]: P3 = [0, 0, 0]): string => `T${t} M6\nG0 X${x0 + a} Y${y0 + b}\nZ${5 + c}\nG1 Z${z + c} F200\nG1 X${x1 + a} Y${y1 + b}\nG0 Z${5 + c}\n`;
const nc = (...parts: string[]): string => `%\nO1\n${HEAD}${parts.join('')}M30\n%\n`;
const TOP = cut(2, -3, -5, 10, 65, 10);
const ROUGH = cut(2, -2, -5, 10, 65, 10);
const slot = (o?: P3): string => cut(2, -4, 20, -5, 20, 45, o);
const step = (o?: P3): string => cut(1, -2, -8, 1, 68, 1, o);
const LOW = slot() + step();
const STOCK = { min: [0, 0, -20], max: [60, 40, 0] };

const run = (input: ShapeInput): ShapeResult => {
  const g = (input.seats ? fitSeats : input.across ? compareSides : input.flip ? compareFlip : compareShapes)(input, PART);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value.result;
};
interface Got {
  hint: TurnHint | null;
  /** 말한 자리의 줄들과 놓는 법 */
  text: string;
  /** 깎아 본 수 */
  runs: number;
}
function seek(text: string, given: boolean | number, seat: Partial<LeadSeat> = {}): Got {
  const p = parseForView('a.nc', new TextEncoder().encode(text), {});
  const d: ShapeDoc = { nc: p.nc!, mpr: null, scene: p.scene };
  const at: LeadSeat = { unit: 'mm', tol: 0.05, pose: { up: 0, turn: 0 }, shift: [0, 0, 0], fresh: false, auto: false, ...seat };
  const o: ShapeOptions = { tools: {}, stock: () => (given ? ({ ...STOCK, min: [0, 0, -20 - Number(given === true ? 0 : given)] } as never) : null), wcs: (v) => `G${54 + v}`, phone: false, cells: 24 };
  // 목표 모양을 돌려 놓았으면 돌린 상자
  const look = lookStl(PART, at.pose.turn ? [-1, 0, 0, 0, -1, 0, 0, 0, 1] : null, MAX_GRID_NODES);
  const g = seatAll(d, null, [null], at, look, o);
  if (!('input' in g.ready)) throw new Error(plainText(g.ready));
  const line = (l: number): string => sourceLine(d.nc!.source, l).trim();
  const steps = seekTurns(d.nc!, run({ ...g.ready.input, who: splitRows(d.nc!).flatMap((r) => (r.move < 0 ? [] : [r.move])) }), { optional: (r) => line(r.line).startsWith('M1'), air: inAir(d.nc!, g), given: g.given, seats: (rows) => trySeats(d.nc!, rows, g, at), sides: (rows) => trySides(d.nc!, rows, g, at), plan: (rows, how, to) => tryCuts(d, rows, how, at, look, o, to) });
  let r = steps.next();
  let runs = 0;
  while (!r.done) {
    // 대어 보기만 한 것은 깎지 않는다
    if (!r.value.seats) runs++;
    r = steps.next(run(r.value));
  }
  const h = r.value;
  return { hint: h, text: h ? [h.why, ...h.at.map((x) => line(x.line)), ...(h.how.turn ? ['180°'] : [])].join(' ') : '', runs };
}
/** [이름, 글, 소재를 아나(수면 아래에 그만큼 더 있다), 답] */
type Case = [string, string, boolean | number, string, Partial<LeadSeat>?];
const wrong = (list: Case[]): unknown[] =>
  list.flatMap(([name, text, given, want, seat]) => {
    const got = seek(text, given, seat);
    return got.text === want ? [] : [[name, got.text, got.runs]];
  });

describe('물림이 바뀐 자리 찾기', () => {
  it('뒤집은 뒤가 목표를 파먹으면 그 자리를 말한다. 공구를 바꾸거나 칩을 치우려던 멈춤이 사이에 있어도', () => {
    expect(
      wrong([
        ['멈춤 하나', nc(TOP, 'M0\n', LOW), true, 'seen M0'],
        ['소재를 모름', nc(TOP, 'M0\n', LOW), false, 'seen M0'],
        ['멈춤과 좌표계', nc(TOP, 'M0\nG55\n', LOW), true, 'seen M0'],
        ['좌표계만', nc(TOP, 'G55\n', LOW), true, 'seen G55'],
        ['공구마다 M1', nc(ROUGH, 'M1 (A)\n', TOP, 'M0 (B)\n', slot(), 'M1 (C)\n', step()), true, 'seen M0 (B)'],
        ['칩을 치우며', nc(ROUGH, 'M0 (A)\n', TOP, 'M0 (B)\n', slot(), 'M0 (C)\n', step()), true, 'seen M0 (B)'],
        ['위 아래 위', nc(ROUGH, 'M0 (A)\n', LOW, 'M0 (B)\n', TOP), true, 'seen M0 (A) M0 (B)'],
        ['앞쪽도 뒤쪽도 0.3 파먹음', nc(cut(2, -3.3, -5, 10, 65, 10), 'M0\n', cut(2, -4.3, 20, -5, 20, 45), step()), true, 'seen M0'],
      ]),
    ).toEqual([]);
  });

  it('Y축을 축으로 뒤집었거나 원점을 다르게 두었으면 그렇게 놓았을 때 맞는 것을 고른다', () => {
    const faces = [5, 15, 25, 35].map((y) => cut(1, 0, -8, y, 68, y));
    const [half, floor]: P3[] = [[-30, -20, 0], [0, 0, 20]] as never;
    expect(
      wrong([
        ['Y축', nc(TOP, 'M0\n', cut(2, -4, 40, -5, 40, 45), cut(1, -2, -8, 39, 68, 39)), true, 'seen M0 180°'],
        // 단 하나만 깎으면 절삭 범위의 가운데는 부품의 가운데가 아니다: 앞쪽과 같은 구석으로 본다
        ['단 하나, 소재를 모름', nc(TOP, 'M0\n', step()), false, 'seen M0'],
        // 위에서 깎은 것으로 보면 부품을 지나지 않는다
        ['원점이 가운데', nc(TOP, 'M0\n', slot(half), step(half)), true, 'idle M0'],
        ['바닥이 원점', nc(TOP, 'M0\n', slot(floor), step(floor)), true, 'idle M0'],
        // 위도 아래도 고르기만 하면 뒤의 것은 이미 깎인 데를 다시 지난다. 소재는 아래에 2가 남아 있다
        ['뒤집어 두께만 맞춤', nc(...faces, TOP, 'M0\n', ...faces), 2, 'idle M0'],
      ]),
    ).toEqual([]);
  });

  it('물림이 바뀌지 않은 멈춤에서는 말하지 않는다. 파먹지 않았으면 깎아 보지도 않는다', () => {
    const quiet: Case[] = [
      ['칩을 치운 뒤 0.3 깊음', nc(ROUGH, 'M0\n', cut(2, -3.3, -5, 10, 65, 10)), true, ''],
      ['공구를 바꾼 뒤 옆으로 0.4', nc(ROUGH, 'M1\n', cut(2, -3, -5, 10.4, 65, 10.4)), true, ''],
      ['멈춘 뒤 없는 홈', nc(TOP, 'M0\n', cut(2, -1, -5, 25, 65, 25)), true, ''],
      ['같은 부품 둘, 하나가 깊음', nc(TOP, 'M0\nG55\n', cut(2, -3.2, -5, 10, 65, 10)), true, ''],
      ['같은 길을 한 번 더', nc(TOP, 'M0\n', TOP), 2, ''],
      ['원점을 모르는 다른 좌표계', nc(ROUGH, 'G55\n', cut(2, -3, -35, -10, 35, -10)), true, ''],
      ['목표 모양이 5 어긋남', nc(ROUGH, 'M0\n', TOP), true, '', { shift: [0, 5, 0] }],
    ];
    expect(wrong(quiet)).toEqual([]);
    // 건너뛸 수 있는 멈춤에서는 뒤집지 않는다
    expect([nc(ROUGH, 'M0\n', TOP), nc(TOP, 'M1\n', LOW)].map((t) => seek(t, true)).map((x) => [x.text, x.runs])).toEqual([['', 0], ['', 0]]);
  });

  it('프로그램이 끝난 뒤의 프로그램은 견준 답이 맞아도 말한다', () => {
    const got = seek(`${nc(TOP)}O2\n${HEAD}${LOW}M30\n%\n`, true);
    expect([got.text, got.runs, splitRows(parseForView('a.nc', new TextEncoder().encode(nc(TOP)), {}).nc!)]).toEqual(['next O2', 0, []]);
  });
});
