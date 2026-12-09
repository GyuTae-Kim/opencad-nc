// 470차: G-code 방언(Fanuc·Haas 밀링)에서 앞 고정 사이클(G81)이 켜진 채 이동 꼴 G(G0·G1·G2·G3) 블록을 읽지 못하면
// (모르는 이름·끊긴 식·짝 없는 대괄호) 전에는 블록 잡기가 「읽을 수 없는 블록」으로 알리고 블록만 건너뛰어 앞 사이클이 그대로 남았다 —
// 뒤 좌표만 있는 줄마다 앞 사이클(깊이)로 구멍을 그림(바른 `G1 X30 Y10`이었다면 사이클이 꺼져 이동으로 그렸을 줄).
// 이제 그 줄(주석 뺀)이 이동 꼴 G 낱말을 들면 모달 사이클을 끈다(바른 블록이면 그 G가 사이클을 껐을 것 — G80 줄과 같은 그림).
// 알림은 이미 있는 「읽을 수 없는 블록 — …」 그대로(새 원문 0). 이동 모달은 바꾸지 않는다(깨진 줄의 이동 꼴을 뒤 줄에 물려줄지는 결정 거리).
// 이동 꼴 G 낱말이 없거나 주석에만 든 깨진 줄은 앞 사이클이 남는 것이 맞다(대조 — 469차 ③ 그대로).
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { FLAG_CYCLE, moveEnd, type NcProgram } from '../src/model';

type D = 'fanuc' | 'haas';
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const run = (text: string, dialect: D = 'fanuc'): NcProgram => parseGcode(text, { dialect });
const head = 'G90 G17 G21\nG0 X0 Y0 Z50\n';
const ON = 'G81 X10 Y10 Z-5 R2 F100\n';
const AFTER = 'X30 Y10\nX40 Y10\nG80\nG0 Z50\n';
/** 구멍마다 [x, 바닥 z] */
const holeXs = (p: NcProgram): number[][] => Array.from({ length: p.holes.count }, (_, h) => [r3(p.holes.top[h * 3]!), r3(p.holes.bottom[h * 3 + 2]!)]);
const cycleMoves = (p: NcProgram): number => {
  let n = 0;
  for (let i = 0; i < p.moves.count; i++) if (p.moves.flags[i]! & FLAG_CYCLE) n++;
  return n;
};
const last = (p: NcProgram): number[] => moveEnd(p.moves, p.moves.count - 1).map(r3);
const unread = (p: NcProgram): string[] => p.warnings.filter((w) => w.includes('읽을 수 없는 블록'));

/** [방언, 못 읽는 이동 꼴 G 블록] */
const BAD: [D, string][] = [
  ['fanuc', 'G0 X30 Y[ABC]'],
  ['fanuc', 'G1 X30 Y[2*] F200'],
  ['fanuc', 'G2 X30 Y10 R[[1+2]'],
  ['fanuc', 'G3 X30 Y10 R[ABC]'],
  ['fanuc', 'G01 X30 Y[ABC] F200'],
  ['fanuc', 'G1. X30 Y[2*] F200'],
  ['haas', 'G0 X30 Y[2*]'],
  ['haas', 'G1 X30 Y[[1+2] F200'],
  ['haas', 'G2 X30 Y10 R[2*]'],
  ['haas', 'G3 X30 Y10 R[[1+2]'],
];

/** [방언, 이동 꼴 G 낱말이 없거나 주석에만 든 깨진 줄] */
const KEEP: [D, string][] = [
  ['fanuc', 'X30 Y[ABC]'],
  ['fanuc', 'X30 Y[2*] (G1 G0)'],
  ['fanuc', 'X30 Y[[1+2] ; G1'],
  ['haas', 'X30 Y[2*] (G01)'],
];

describe('앞 고정 사이클 뒤 이동 꼴 G 블록을 못 읽으면 모달 사이클을 끔(470차)', () => {
  it.each(BAD)('① %s `%s`: G80 줄과 같은 그림이고 알림은 「읽을 수 없는 블록」 하나 더', (d, bad) => {
    const p = run(head + ON + bad + '\n' + AFTER, d);
    const q = run(head + ON + 'G80\n' + AFTER, d);
    expect(holeXs(p)).toEqual(holeXs(q));
    expect(holeXs(p)).toEqual([[10, -5]]);
    expect(p.moves.count).toBe(q.moves.count);
    expect(cycleMoves(p)).toBe(cycleMoves(q));
    expect(last(p)).toEqual([40, 10, 50]);
    const extra = p.warnings.filter((w) => !q.warnings.includes(w));
    expect(extra).toHaveLength(1);
    expect(extra[0]).toContain('읽을 수 없는 블록');
  });

  it.each(['fanuc', 'haas'] as D[])('② %s 대조: 바르게 쓴 `G1 X30 Y10`은 사이클을 끔 — 구멍은 첫 G81 하나·알림 0', (d) => {
    const p = run(head + ON + 'G1 X30 Y10 F200\n' + AFTER, d);
    expect(holeXs(p)).toEqual([[10, -5]]);
    expect(unread(p)).toHaveLength(0);
  });

  it.each(KEEP)('③ %s `%s` 대조: 앞 G81이 남음 — 깨진 줄을 뺀 프로그램과 같은 구멍', (d, bad) => {
    const p = run(head + ON + bad + '\n' + AFTER, d);
    const q = run(head + ON + AFTER, d);
    expect(holeXs(p)).toEqual(holeXs(q));
    expect(holeXs(p)).toHaveLength(3);
    expect(unread(p)).toHaveLength(1);
  });

  it.each(['fanuc', 'haas'] as D[])('④ %s 대조: 앞 사이클 없이 깨진 `G1 X30 Y[2*]` — 구멍 0·알림 하나', (d) => {
    const p = run(head + 'G1 X30 Y[2*] F200\nX40 Y10\nG0 Z50\n', d);
    expect(p.holes.count).toBe(0);
    expect(unread(p)).toHaveLength(1);
  });
});
