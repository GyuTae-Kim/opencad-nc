/**
 * 604차: 물림을 나눌 자리 권하기에서 남은 셋 — 외곽만 반씩 깎는 뒤쪽(halves), 부품을 옆으로 세운 물림(src/app/seats.ts sideSeatsOf · turn-hint.ts standing), 더한 파일 안의 자리(setups.ts aloneOf · cutInto).
 *
 * 처음 견준 답은 파먹은 자리와 이동만 쓰므로 점을 덜 놓고 그림은 만들지 않는다(few · skip — 606차).
 * 부품은 60 × 40 × 20 판(X 0~60 · Y 0~40 · Z −20~0)이다. 물림마다 프로그램은 만든 쪽이 부품의 점을 세우고 원점을 옮겨 적으므로 놓은 방향과 옮길 거리의 참값을 손으로 안다
 */
import { describe, expect, it } from 'vitest';
import { plainText } from '../src/app/filetext';
import { parseForView } from '../src/app/payload';
import { shiftOf, turnedPose, type Front } from '../src/app/seats';
import { aloneOf, cutInto, inAir, newSetup, seatAll, tryCuts, trySeats, trySides, type LeadSeat, type Setup } from '../src/app/setups';
import { UPS, poseOf, type ShapeDoc, type ShapeOptions } from '../src/app/shape-setup';
import { originOf, splitRows } from '../src/app/split';
import { seekTurns, type TurnHint } from '../src/app/turn-hint';
import { compareFlip } from '../src/sim/flip';
import { MAX_GRID_NODES } from '../src/sim/grid';
import { fitSeats } from '../src/sim/seat-fit';
import { compareShapes, type ShapeInput, type ShapeResult } from '../src/sim/shape';
import { compareSides } from '../src/sim/sides';
import { boxOf, lookStl, readStl, type Stl } from '../src/sim/target';
import { sourceLine } from '../src/text';
import { binary, boxes } from './stl-parts';

type P3 = readonly number[];
/** 부품의 점을 물림의 좌표로: 위로 올 면(UPS의 이름)과 원점으로 잡은 부품의 점 */
const stand = (up: (typeof UPS)[number], zero: P3) => {
  const m = poseOf({ up: UPS.indexOf(up), turn: 0 });
  const turn = (p: P3): number[] => [0, 1, 2].map((r) => m[r * 3]! * p[0]! + m[r * 3 + 1]! * p[1]! + m[r * 3 + 2]! * p[2]!);
  const o = turn(zero);
  return (p: P3): number[] => turn(p).map((v, a) => v - o[a]!);
};
type Place = ReturnType<typeof stand>;
const plate = (...cuts: number[][]): Stl => readStl(binary(boxes([[0, 0, -20, 60, 40, 0, 1], ...cuts.map((c) => [...c, 0])])));
const n = (v: number): string => (Math.round(v * 1e4) / 1e4 + 0).toFixed(4);
/** 부품의 점들을 차례로 지나며 깎는 줄들 */
const path = (at: Place, t: number, ...points: P3[]): string => {
  const [p, ...rest] = points.map(at) as [number[], ...number[][]];
  const up = n(p[2]! + 45);
  return `T${t} M6\nG0 Z${up}\nX${n(p[0]!)} Y${n(p[1]!)}\nG1 Z${n(p[2]!)} F200\n${rest.map((q) => `X${n(q[0]!)} Y${n(q[1]!)}\n`).join('')}G0 Z${up}\n`;
};
/** 외곽을 off만큼 떨어져 부품의 높이 z에서 한 바퀴(날 T1의 반지름은 5) */
const ring = (at: Place, z: number, off = 5): string => path(at, 1, ...[[30, -off], [60 + off, -off], [60 + off, 40 + off], [-off, 40 + off], [-off, -off], [30, -off]].map((p) => [...p, z]));
const front = stand('+Z', [0, 0, 0]);
const back = stand('-Z', [0, 40, -20]);
const HEAD = '(T1 D=10. CR=0. - FLAT END MILL)\n(T2 D=4. CR=0. - FLAT END MILL)\nG21 G90 G17 G54\n';
const nc = (...parts: string[]): string => `%\nO1\n${HEAD}${parts.join('')}M30\n%\n`;
const top = (z = -3): string => path(front, 2, [-5, 10, z], [65, 10, z]);
const TOP = [0, 8, -3, 60, 12, 0];

const run = (input: ShapeInput, part: Stl): ShapeResult => {
  const g = (input.seats ? fitSeats : input.across ? compareSides : input.flip ? compareFlip : compareShapes)(input, part);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value.result;
};
const docOf = (text: string): ShapeDoc => ((p) => ({ nc: p.nc!, mpr: null, scene: p.scene }))(parseForView('a.nc', new TextEncoder().encode(text), {}));
const optionsOf = (margin = 0): ShapeOptions => ({ tools: {}, stock: () => ({ min: [-margin, -margin, -20], max: [60 + margin, 40 + margin, 0] }) as never, wcs: (v) => `G${54 + v}`, phone: false, cells: 40 });
const LEAD: LeadSeat = { unit: 'mm', tol: 0.05, pose: { up: 0, turn: 0 }, shift: [0, 0, 0], fresh: false, auto: false };

function seek(text: string, part: Stl, o = optionsOf()): { hint: TurnHint | null; d: ShapeDoc; said: string } {
  const d = docOf(text);
  const look = lookStl(part, null, MAX_GRID_NODES);
  const g = seatAll(d, null, [null], { ...LEAD }, look, o);
  if (!('input' in g.ready)) throw new Error(plainText(g.ready));
  const line = (l: number): string => sourceLine(d.nc!.source, l).trim();
  const steps = seekTurns(d.nc!, run({ ...g.ready.input, few: true, skip: 'mesh', who: splitRows(d.nc!).map((r) => r.move) }, part), { optional: () => false, air: inAir(d.nc!, g), given: g.given, seats: (rows) => trySeats(d.nc!, rows, g, LEAD), sides: (rows) => trySides(d.nc!, rows, g, LEAD), plan: (rows, how, to) => tryCuts(d, rows, how, LEAD, look, { ...o, cells: 40 }, to) });
  let r = steps.next();
  while (!r.done) r = steps.next(run(r.value, part));
  const hint = r.value;
  if (!hint) return { hint, d, said: '' };
  const seat: Front = { pose: LEAD.pose, shift: LEAD.shift, box: g.box, stock: g.stock, given: g.given, zero: originOf(d.nc!)?.o ?? [0, 0, 0] };
  const said = (hint.to ?? [hint.how]).map((h, k) => `${line(hint.at[k]!.line)} ${!h ? '위' : ((pose) => `${UPS[pose.up]} ${pose.turn * 90}° ${shiftOf(seat, pose, h).map((v) => Math.round(v * 100) / 100 + 0).join(' ')}`)(h.side ?? turnedPose(LEAD.pose, h.turn))}`);
  return { hint, d, said: `${hint.why} | ${said.join(' | ')}` };
}

describe('외곽만 반씩 깎는 뒤쪽(604차)', () => {
  const part = plate(TOP);
  // 부품의 둘레에 12씩 큰 소재: 폭 10의 홈 밖에 폭 2의 틀이 남는다
  const wide = optionsOf(12);

  it('뒤집어 깎은 것으로 보면 두 쪽의 홈이 만나 틀이 떨어지고, 위에서 깎은 것으로 보면 다시 지나갈 뿐이면 말한다', () => {
    expect(seek(nc(top(), ring(front, -10.5), 'M0\n', ring(back, -9.5)), part, wide).said).toBe('halves | M0 -Z 0° 0 40 -20');
  });

  it('위에서 한 겹 더 내려갔거나 벽을 다듬은 외곽이면 말하지 않는다', () => {
    const forms: [string, string][] = [
      ['한 겹 더', nc(top(), ring(front, -7), 'M0\n', ring(front, -14))],
      // 0.3은 칸(2)보다 얇다
      ['벽을 다듬음', nc(top(), ring(front, -12, 5.3), 'M0\n', ring(front, -12))],
    ];
    expect(forms.flatMap(([name, text]) => ((s) => (s ? [`${name}: ${s}`] : []))(seek(text, part, wide).said))).toEqual([]);
  });
});

describe('부품을 옆으로 세운 물림(604차)', () => {
  /** 위의 홈, 앞면(−Y)에 X로 가로지른 홈(z −12~−8, 깊이 6), 오른쪽 면(+X)에 네모 자리(y 15~25 · z −15~−5, 깊이 4) */
  const part = plate(TOP, [0, 0, -12, 60, 6, -8], [56, 15, -15, 60, 25, -5]);
  const slot = (at: Place): string => path(at, 2, [-5, 6, -10], [65, 6, -10]);
  const pocket = (at: Place): string => path(at, 2, [56, 17, -13], [56, 23, -13], [56, 23, -7], [56, 17, -7], [56, 17, -13], [56, 20, -13], [56, 20, -7]);

  it('어느 옆면을 어느 원점에서 깎는지 찾는다', () => {
    const at = stand('-Y', [0, 0, -20]);
    // 앞면이 위로 오면 부품의 점 (0, 0, −20)이 원점이다
    expect(seek(nc(top(), 'M0\n', slot(at)), part).said).toBe('seen | M0 -Y 0° 0 20 0');
    const right = stand('+X', [60, 0, 0]);
    expect(seek(nc(top(), 'M0 (A)\n', slot(at), 'M0 (B)\n', pocket(right)), part).said).toBe('seen | M0 (A) -Y 0° 0 20 0 | M0 (B) +X 0° 0 0 -60');
  });

  it('뒤집은 물림과 옆으로 세운 물림이 함께 있으면 저마다의 놓는 법을 말하고, 그대로 나누면 답이 같다', () => {
    const both = plate(TOP, [18, 0, -20, 22, 40, -16], [0, 0, -12, 60, 6, -8]);
    const { said, hint } = seek(nc(top(), 'M0 (A)\n', path(back, 2, [20, -5, -16], [20, 45, -16]), 'M0 (B)\n', slot(stand('-Y', [0, 0, -20])), 'M0 (C)\n', top()), both);
    expect(said).toBe('seen | M0 (A) -Z 0° 0 40 -20 | M0 (B) -Y 0° 0 20 0 | M0 (C) 위');
    const r = run(hint!.cut!.turns.length ? (tryAgain(hint!, both) as ShapeInput) : (null as never), both);
    expect([r.less, r.more].map((v) => Math.round(v * 10) / 10)).toEqual([0, 0]);
  });

  it('칩을 치우려던 멈춤 뒤에 위에서 정말로 파먹은 것은 옆으로 세운 것으로 말하지 않는다', () => {
    expect(seek(nc(top(), 'M0\n', path(front, 2, [30, -5, -4], [30, 45, -4])), part).said).toBe('');
  });
});

/** 말한 대로 나눈 물림들을 처음부터 준비한 것 */
function tryAgain({ cut }: TurnHint, part: Stl): ShapeInput | null {
  const turns = cut!.turns as (Setup | null)[];
  const boxesOf = turns.slice(1).map((s) => boxOf(part, poseOf(turns.find((x) => x && x === s?.like)?.pose ?? (s!.like === null ? LEAD.pose : s!.pose))));
  const first = cut!.first!;
  const { ready } = seatAll(first, first, turns, { ...LEAD }, { ...lookStl(part, null, MAX_GRID_NODES), more: boxesOf }, optionsOf());
  return 'input' in ready ? ready.input : null;
}

describe('더한 파일 안의 자리(604차)', () => {
  /** 위에 홈, 아래에 Y로 가로지른 홈(x 18~22, 깊이 4)과 y 34 너머의 단(깊이 2) */
  const part = plate(TOP, [18, 0, -20, 22, 40, -16], [0, 34, -20, 60, 40, -18]);
  const low = path(back, 2, [20, -5, -16], [20, 45, -16]) + path(back, 1, [-8, 39, -18], [68, 39, -18]);

  it('그 파일 하나만 놓고 찾은 것을 그 파일 뒤에 끼우면, 깎는 쪽은 연 문서에서 본 것이고 놓은 자리는 깎아 본 그대로다', () => {
    const d = docOf(nc(top(-1)));
    // 더한 파일: 아래를 깎고 다시 뒤집어 위의 홈을 정삭한다
    const file = docOf(nc(low, 'M0 (BACK)\n', top()));
    const s = newSetup({ doc: file, whole: file, pose: { up: 1, turn: 0 }, shift: [0, 40, -20], fresh: false, seat: true, title: 'low.nc' });
    const turns = [null, s];
    const look = { ...lookStl(part, null, MAX_GRID_NODES), more: [boxOf(part, poseOf(s.pose))] };
    const { d: own, on, look: seen } = aloneOf(d, turns, s, LEAD, look);
    expect([on.pose, on.shift, seen.min, seen.max]).toEqual([{ up: 1, turn: 0 }, [0, 40, -20], [0, -40, 0], [60, 0, 20]]);
    const o: ShapeOptions = { ...optionsOf(), stock: () => null };
    const g = seatAll(own, null, [null], { ...on }, seen, o);
    if (!('input' in g.ready)) throw new Error(plainText(g.ready));
    const m = own.nc!;
    const steps = seekTurns(m, run({ ...g.ready.input, few: true, skip: 'mesh', who: splitRows(m).map((r) => r.move) }, part), { optional: () => false, air: inAir(m, g), given: g.given, added: true, seats: (rows) => trySeats(m, rows, g, on), sides: (rows) => trySides(m, rows, g, on), plan: (rows, how, to) => tryCuts(own, rows, how, on, seen, { ...o, cells: 40 }, to) });
    let r = steps.next();
    while (!r.done) r = steps.next(run(r.value, part));
    const hint = r.value!;
    expect(hint.at.map((x) => sourceLine(m.source, x.line).trim())).toEqual(['M0 (BACK)']);
    const { turns: next, shift } = cutInto(turns, s, hint.cut!, { nc: d.nc!, pose: LEAD.pose, shift: LEAD.shift });
    const piece = next[2]!;
    expect([next.length, shift, piece.of === s, piece.under, piece.across, UPS[piece.pose.up], piece.shift.map((v) => Math.round(v * 100) / 100 + 0), s.seat]).toEqual([3, null, true, false, false, '+Z', [0, 0, 0], true]);
  });

  it('놓은 자리가 틀린 파일에서는 말하지 않는다', () => {
    const file = docOf(nc(low, 'M0\n', top()));
    const g = seatAll(file, null, [null], { ...LEAD, pose: { up: 1, turn: 0 }, shift: [9, 31, -23] }, { ...lookStl(part, poseOf({ up: 1, turn: 0 }), MAX_GRID_NODES) }, { ...optionsOf(), stock: () => null });
    if (!('input' in g.ready)) throw new Error(plainText(g.ready));
    const m = file.nc!;
    const steps = seekTurns(m, run({ ...g.ready.input, few: true, skip: 'mesh', who: splitRows(m).map((r) => r.move) }, part), { optional: () => false, air: () => false, given: false, added: true, seats: (rows) => trySeats(m, rows, g, { ...LEAD, pose: { up: 1, turn: 0 }, shift: [9, 31, -23] }), sides: () => null, plan: () => null });
    let r = steps.next();
    while (!r.done) r = steps.next(run(r.value, part));
    expect(r.value).toBe(null);
  });
});
