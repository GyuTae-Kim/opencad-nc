/**
 * 602차: 뒤집어 물린 부품이 놓인 자리를 대어 보고 찾기(src/sim/seat-fit.ts · src/app/seats.ts · turn-hint.ts).
 *
 * 부품은 60 × 40 × 20 판(X 0~60 · Y 0~40 · Z −20~0)이다. 위에 홈(y 8~12, 깊이 3), 아래에 홈(x 18~22, 깊이 4)과 단(y 34~40, 깊이 2)이 있다. 뒤쪽 프로그램은 만든 쪽이 부품의 점을 뒤집고 돌리고 원점을 옮겨 적으므로,
 * 목표 모양을 옮길 거리의 참값을 손으로 안다: 원점으로 잡은 점을 뒤집고 돌린 것의 부호를 바꾼 것
 */
import { describe, expect, it } from 'vitest';
import { affine } from '../src/affine';
import { plainText } from '../src/app/filetext';
import { parseForView } from '../src/app/payload';
import { shiftOf, turnedPose, type Front } from '../src/app/seats';
import { inAir, seatAll, tryCuts, trySeats, trySides, type LeadSeat } from '../src/app/setups';
import type { ShapeDoc, ShapeOptions } from '../src/app/shape-setup';
import { originOf, splitRows } from '../src/app/split';
import { seekTurns } from '../src/app/turn-hint';
import { compareFlip } from '../src/sim/flip';
import { MAX_GRID_NODES } from '../src/sim/grid';
import { FIT, fitSeats } from '../src/sim/seat-fit';
import { compareShapes, type ShapeInput, type ShapeResult } from '../src/sim/shape';
import { compareSides } from '../src/sim/sides';
import { lookStl, readStl, type Stl } from '../src/sim/target';
import { sourceLine } from '../src/text';
import { binary, boxes } from './stl-parts';

const plate = (...cuts: number[][]): Stl => readStl(binary(boxes([[0, 0, -20, 60, 40, 0, 1], ...cuts.map((c) => [...c, 0])])));
const PART = plate([0, 8, -3, 60, 12, 0], [18, 0, -20, 22, 40, -16], [0, 34, -20, 60, 40, -18]);
type P3 = readonly [number, number, number];
/** 부품의 점을 놓은 물림의 좌표로 */
type Place = (x: number, y: number, z: number) => P3;
const front: Place = (x, y, z) => [x, y, z];
/** X축을 축으로 뒤집고 위에서 보아 반시계로 90°씩 turn번 돌린 뒤 옮긴다 */
const flipped = (turn: number, [a, b, c]: P3): Place => (x, y, z) => {
  let p = [x, -y];
  for (let k = 0; k < turn; k++) p = [-p[1]!, p[0]!];
  return [p[0]! + a, p[1]! + b, c - z];
};
const n = (v: number): string => (Math.round(v * 1e4) / 1e4 + 0).toFixed(4);
/** 곧은 길 하나를 깎는 줄들(부품의 점 둘) */
const path = (at: Place, t: number, from: P3, to: P3): string => {
  const [p, q] = [at(...from), at(...to)];
  const up = n(p[2] + 40);
  return `T${t} M6\nG0 Z${up}\nX${n(p[0])} Y${n(p[1])}\nG1 Z${n(p[2])} F200\nX${n(q[0])} Y${n(q[1])}\nG0 Z${up}\n`;
};
const top = (at: Place = front, z = -3): string => path(at, 2, [-5, 10, z], [65, 10, z]);
const low = (at: Place): string => path(at, 2, [20, -5, -16], [20, 45, -16]) + path(at, 1, [-8, 39, -18], [68, 39, -18]);
const HEAD = '(T1 D=10. CR=0. - FLAT END MILL)\n(T2 D=4. CR=0. - FLAT END MILL)\n(T3 D=8. CR=0. - FLAT END MILL)\nG21 G90 G17 G54\n';
const nc = (...parts: string[]): string => `%\nO1\n${HEAD}${parts.join('')}M30\n%\n`;

const TOOLS = { 1: { kind: 'flat', diameter: 10 }, 2: { kind: 'flat', diameter: 4 } } as unknown as ShapeOptions['tools'];
const run = (input: ShapeInput, part: Stl): ShapeResult => {
  const g = (input.seats ? fitSeats : input.across ? compareSides : input.flip ? compareFlip : compareShapes)(input, part);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value.result;
};
/** 말한 까닭과 줄, 돌린 각, 옮길 거리(말하지 않았으면 빈 글)와 깎아 본 수. raw = 소재가 부품보다 위로 큰 만큼(모르면 null) */
function seek(text: string, { part = PART, raw = 0 as number | null, shift = [0, 0, 0], name = 'a.nc', tools = {} as ShapeOptions['tools'] } = {}): [string, number] {
  const p = parseForView(name, new TextEncoder().encode(text), {});
  const d: ShapeDoc = { nc: p.nc!, mpr: null, scene: p.scene };
  const at: LeadSeat = { unit: 'mm', tol: 0.05, pose: { up: 0, turn: 0 }, shift: [...shift], fresh: false, auto: false };
  const box = { min: shift.map((v, a) => v + [0, 0, -20][a]!), max: shift.map((v, a) => v + [60, 40, raw ?? 0][a]!) };
  const o: ShapeOptions = { tools, stock: () => (raw === null ? null : (box as never)), wcs: (v) => `G${54 + v}`, phone: false, cells: 24 };
  const look = lookStl(part, null, MAX_GRID_NODES);
  const g = seatAll(d, null, [null], at, look, o);
  if (!('input' in g.ready)) throw new Error(plainText(g.ready));
  const line = (l: number): string => sourceLine(d.nc!.source, l).trim();
  const steps = seekTurns(d.nc!, run({ ...g.ready.input, who: splitRows(d.nc!).map((r) => r.move) }, part), { optional: (r) => line(r.line).startsWith('M1'), air: inAir(d.nc!, g), given: g.given, seats: (rows) => trySeats(d.nc!, rows, g, at), sides: (rows) => trySides(d.nc!, rows, g, at), plan: (rows, how, to) => tryCuts(d, rows, how, at, look, o, to) });
  let r = steps.next();
  let runs = 0;
  while (!r.done) {
    if (!r.value.seats) runs++;
    r = steps.next(run(r.value, part));
  }
  if (!r.value) return ['', runs];
  const { why, at: rows, how } = r.value;
  const seat: Front = { pose: at.pose, shift: at.shift, box: g.box, stock: g.stock, given: g.given, zero: originOf(d.nc!)?.o ?? [0, 0, 0] };
  return [`${why} ${rows.map((x) => line(x.line)).join(' ')} ${how.turn * 90}° ${shiftOf(seat, turnedPose(at.pose, how.turn), how).map((v) => Math.round(v * 100) / 100 + 0).join(' ')}`, runs];
}

describe('뒤집어 물린 부품이 놓인 자리', () => {
  it('90°씩 돌렸거나 원점을 다른 점에 잡았어도 참 자리를 찾는다', () => {
    // 뒤집은 판은 X 0~60 · Y −40~0이고, 90° 돌리면 X 0~40 · Y 0~60, 270° 돌리면 X −40~0 · Y −60~0이다. 부품의 윗면(뒤집은 아랫면)은 Z 20이라 −20만큼 옮기면 Z0이다
    const cases: [string, string, Parameters<typeof seek>[1], string][] = [
      ['90° 돌림, 왼쪽 앞 구석', nc(top(), 'M0\n', low(flipped(1, [0, 0, -20]))), {}, 'seen M0 90° 0 0 -20'],
      ['270° 돌림, 가운데', nc(top(), 'M0\n', low(flipped(3, [20, 30, -20]))), {}, 'seen M0 270° 20 30 -20'],
      ['앞쪽과 같은 구석', nc(top(), 'M0\n', low(flipped(0, [0, 0, -20]))), {}, 'seen M0 0° 0 0 -20'],
      ['오른쪽 뒤 구석, Z0은 바닥', nc(top(), 'M0\n', low(flipped(0, [-60, 0, 0]))), {}, 'idle M0 0° -60 0 0'],
      // 앞쪽의 원점이 부품에서 멀면(지그) 뒤쪽도 같은 좌표에 놓인다
      ['지그의 원점', nc(top((x, y, z) => [x + 100, y + 50, z + 30]), 'M0\n', low(flipped(2, [160, 50, 10]))), { shift: [100, 50, 30] }, 'seen M0 180° 160 50 10'],
      // 원점이 부품보다 1.5 높은 소재의 윗면이다. 소재가 적혀 있지 않으면 내려 보아 찾는다
      ['소재의 윗면, 소재를 모름', nc(top(), 'M0\n', low(flipped(0, [0, 40, -21.5]))), { raw: null }, 'seen M0 0° 0 40 -21.5'],
    ];
    expect(cases.flatMap(([name, text, o, want]) => ((got) => (got === want ? [] : [[name, got]]))(seek(text, o)[0]))).toEqual([]);
  });

  it('구멍만 뚫는 뒤쪽, 원호로 들어가는 길, 다른 컨트롤러의 글에서도 찾는다', () => {
    const at = flipped(0, [0, 40, -20]);
    // 아래의 네모 자리 셋(한 변 8 · 깊이 6)에 지름 8로 뚫는다
    const holes = plate([0, 8, -3, 60, 12, 0], ...[[10, 6], [50, 6], [10, 24]].map(([x, y]) => [x! - 4, y! - 4, -20, x! + 4, y! + 4, -14]));
    const [a, b, c] = [[10, 6], [50, 6], [10, 24]].map(([x, y]) => at(x!, y!, -14)) as [P3, P3, P3];
    const drill = `T3 M6\nG0 Z20\nG98 G81 X${n(a[0])} Y${n(a[1])} Z-6. R2. F100\nX${n(b[0])} Y${n(b[1])}\nX${n(c[0])} Y${n(c[1])}\nG80\nG0 Z20\n`;
    // 단을 원호로 들어가 깎는다
    const arc = `${path(at, 2, [20, -5, -16], [20, 45, -16])}T1 M6\nG0 Z20\nX-12. Y5.\nG1 Z-2. F200\nG3 X-8. Y1. I4. J0.\nG1 X68. Y1.\nG0 Z20\n`;
    const siemens = `G71 G90 G17 G54\n${`${top()}M0\n${low(at)}`.replace(/T(\d) M6/g, 'T$1 D1\nM6')}M30\n`;
    expect([seek(nc(top(), 'M0\n', drill), { part: holes })[0], seek(nc(top(), 'M0\n', arc))[0], seek(siemens, { name: 'a.mpf', tools: TOOLS })[0]]).toEqual(['seen M0 0° 0 40 -20', 'seen M0 0° 0 40 -20', 'seen M0 0° 0 40 -20']);
  });

  it('위에서 깎아도 파먹지는 않지만 남은 살 위를 떠서 지나가면 뒤집은 것으로 말하고, 바르게 깎은 것이면 깎아 보지도 않는다', () => {
    // 위의 홈(y 8~12, 깊이 3)은 이 파일이 깎지 않는다. 아래의 홈(y 28~32, 깊이 2)을 깎는 길을 위에서 깎은 것으로 보면 그 홈의 바닥보다 1 위를 지난다
    const part = plate([0, 8, -3, 60, 12, 0], [38, 0, -3, 42, 40, 0], [0, 28, -20, 60, 32, -18]);
    const first = path(front, 2, [40, -5, -3], [40, 45, -3]);
    const under = path(flipped(0, [0, 40, -20]), 2, [-5, 30, -18], [65, 30, -18]);
    expect(seek(nc(first, 'M0\n', under), { part })[0]).toBe('fits M0 0° 0 40 -20');
    expect(seek(nc(first, 'M0\n', top()), { part })).toEqual(['', 0]);
  });

  it('연 문서에 놓은 자리를 다시 맞추면 뒤쪽도 맞춘 자리에서 셈한다', () => {
    const p = parseForView('a.nc', new TextEncoder().encode(nc(top(), 'M0\n', low(flipped(0, [0, 40, -20])))), {});
    const d: ShapeDoc = { nc: p.nc!, mpr: null, scene: p.scene };
    const o: ShapeOptions = { tools: {}, stock: () => ({ min: [0, 0, -20], max: [60, 40, 0] }) as never, wcs: () => '', phone: false, cells: 24 };
    const look = lookStl(PART, null, MAX_GRID_NODES);
    // 7만큼 어긋나게 놓은 채 소재의 윗면 가운데에 맞추라고 한다
    const at: LeadSeat = { unit: 'mm', tol: 0.05, pose: { up: 0, turn: 0 }, shift: [0, 7, 0], fresh: true, auto: true };
    const trial = tryCuts(d, splitRows(d.nc!), { turn: 0, at: [['part', 0], ['part', 0], ['part', 1]] }, at, look, o)!;
    expect(trial.seat).toBe('1,0,0,40000,-20000');
  });

  it('대어 본 값은 닿아 지나간 길과 파고든 길을 가린다', () => {
    const p = parseForView('a.nc', new TextEncoder().encode(nc(top())), {});
    const at: LeadSeat = { unit: 'mm', tol: 0.05, pose: { up: 0, turn: 0 }, shift: [0, 0, 0], fresh: false, auto: false };
    const g = seatAll({ nc: p.nc!, mpr: null, scene: p.scene }, null, [null], at, lookStl(PART, null, MAX_GRID_NODES), { tools: {}, stock: () => null, wcs: () => '', phone: false, cells: 128 });
    const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    // 그대로, 옆으로 5, 위로 1, 부품에서 떨어진 데
    const to = [[0, 0, 0], [0, 5, 0], [0, 0, 1], [0, 100, 0]].map((v) => affine(I, v));
    const { fits } = run({ ...(g.ready as { input: ShapeInput }).input, who: [], seats: { zero: [[0, 0, 0]], to, slide: [] } }, PART);
    // 길 70 가운데 60이 부품 위다. 처음 내려가는 점은 날의 지름만큼으로 센다
    const share = to.map((_, k) => [1, 2, 3].map((q) => fits![k * FIT + q]! / fits![k * FIT]!));
    expect(share.map(([off, touch, bite]) => [off! < 0.12, touch! > 0.75, bite! > 0.75])).toEqual([[true, true, false], [false, false, true], [false, false, false], [false, false, false]]);
    expect(share[3]![0]).toBeCloseTo(0.5, 6);
  });
});
