// 469차: G-code 방언(Fanuc·Haas 밀링)에서 앞 고정 사이클(G81)이 켜진 채 새 사이클 블록(G82·G83·G80·Haas G77)을 읽지 못하면
// (모르는 이름·끊긴 식·짝 없는 대괄호) 전에는 블록 잡기가 「읽을 수 없는 블록」으로 알리고 블록만 건너뛰어 앞 사이클이 그대로 남았다 —
// 뒤 자리마다 앞 사이클(깊이)로 구멍을 그림(468차 Siemens MCALL과 같은 꼴). 이제 그 줄(주석 뺀)이 고정 사이클 시작·끄기 G 낱말을 들면
// 모달 사이클을 끈다(G80과 같음). 알림은 이미 있는 「읽을 수 없는 블록 — …」 그대로(새 원문 0).
// 사이클 G 없는 깨진 이동(주석에만 G81이 든 줄 포함)은 앞 사이클이 남는 것이 맞다(대조 — 지금 동작 그대로).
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

/** [방언, 못 읽는 새 사이클 블록] */
const BAD: [D, string][] = [
  ['fanuc', 'G82 X20 Y10 Z[ABC] R2 P100'],
  ['fanuc', 'G83 X20 Y10 Z-8 R2 Q[2*]'],
  ['fanuc', 'G82 X20 Y10 Z[[1+2] R2 P100'],
  ['haas', 'G83 X20 Y10 Z-8 R2 Q[2*]'],
  ['haas', 'G77 X20 Y10 Z[[1+2] R2'],
];
const FANUC = BAD.filter(([d]) => d === 'fanuc').map(([, b]) => b);

describe('앞 고정 사이클 뒤 새 사이클 블록을 못 읽으면 모달 사이클을 끔(469차)', () => {
  it.each(BAD)('① %s `%s`: G80 줄과 같은 그림이고 알림은 「읽을 수 없는 블록」 하나 더', (d, bad) => {
    const p = run(head + ON + bad + '\n' + AFTER, d);
    const q = run(head + ON + 'G80\n' + AFTER, d);
    expect(holeXs(p)).toEqual(holeXs(q));
    expect(p.moves.count).toBe(q.moves.count);
    expect(cycleMoves(p)).toBe(cycleMoves(q));
    expect(last(p)).toEqual([40, 10, 50]);
    const extra = p.warnings.filter((w) => !q.warnings.includes(w));
    expect(extra).toHaveLength(1);
    expect(extra[0]).toContain('읽을 수 없는 블록');
  });

  it.each(BAD)('① %s `%s`: 뒤 자리(X30·X40)에 앞 G81 깊이(-5)로 구멍을 그리지 않음 — 앞 자리(X10) 구멍만', (d, bad) => {
    expect(holeXs(run(head + ON + bad + '\n' + AFTER, d))).toEqual([[10, -5]]);
  });

  it.each(BAD)('② 대조 %s `%s`: 앞 사이클 없이 깨진 사이클 블록이면 구멍 0·알림 하나', (d, bad) => {
    const p = run(head + 'G0 X10 Y10\n' + bad + '\n' + AFTER, d);
    expect(holeXs(p)).toEqual([]);
    expect(unread(p)).toHaveLength(1);
  });

  it.each(['X20 Y[ABC]', 'X20 Y[2*] (G81)', 'X20 Y[[1+2] ;G83'])('③ 대조 `%s`: 사이클 G 없는 깨진 이동은 앞 G81이 남아 뒤 자리도 깊이 -5', (bad) => {
    const p = run(head + ON + bad + '\n' + AFTER);
    expect(holeXs(p)).toEqual([[10, -5], [30, -5], [40, -5]]);
    expect(unread(p)).toHaveLength(1);
  });

  it('④ 대조: 깨진 G80 블록도 끔 — 뒤 자리 구멍 0', () => {
    const p = run(head + ON + 'G80 Z[2*]\n' + AFTER);
    expect(holeXs(p)).toEqual([[10, -5]]);
    expect(unread(p)).toHaveLength(1);
  });

  it.each(FANUC)('⑤ 대조 `%s` 뒤 바른 G83 블록이면 그 뒤 자리는 새 사이클 깊이(-12)로', (bad) => {
    const p = run(head + ON + bad + '\nG83 X30 Y10 Z-12 R2 Q4\nX40 Y10\nG80\nG0 Z50\n');
    expect(holeXs(p)).toEqual([[10, -5], [30, -12], [40, -12]]);
  });
});
