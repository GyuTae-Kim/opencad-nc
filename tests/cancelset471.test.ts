// 471차: G-code 방언(Fanuc·Haas 밀링)에서 바른 블록이면 이동 꼴(motionG)이 되어 앞 고정 사이클을 끄는 G 가운데 470차 표(G0~G3·G5.2·G5.3) 밖의 것 —
// 프로브 G31·G38.2~G38.5와 밀링 G33(끝점까지 이송 직선으로 그림), 좌표(X·Y·Z)가 든 G5·G5.1(스플라인) — 을 든 줄을 읽지 못하면
// 전에는 블록 잡기가 「읽을 수 없는 블록」으로 알리고 블록만 건너뛰어 앞 사이클이 그대로 남았다 — 뒤 좌표만 있는 줄마다 앞 사이클(깊이)로 구멍을 그림.
// 이제 깨진 줄 끄기가 「바른 블록이면 껐을 G」와 같다: 조건 없는 G31·G38.x·G33은 블록 G 고르기와 같이 쓰는 표 하나, 좌표가 있을 때만 이동 꼴인
// G5·G5.1은 주석 뺀 줄 글에 그 G와 좌표 낱말이 함께 있을 때만. 알림은 「읽을 수 없는 블록 — …」 그대로(새 원문 0)·이동 모달 그대로.
// 좌표 없는 G5·G5.1(Fanuc 고속·AI 모드 켜기)은 바른 블록도 사이클을 끄지 않으므로 깨진 줄도 앞 사이클이 남는 것이 맞다(대조).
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

/** [방언, 못 읽는 줄, 같은 줄을 바르게 쓴 것] — 470차 표 밖에서 바른 블록이면 motionG가 되는 G */
const BAD: [D, string, string][] = [
  ['fanuc', 'G31 X30 Y[ABC] F100', 'G31 X30 Y10 F100'],
  ['fanuc', 'G38.2 X30 Y[2*] F100', 'G38.2 X30 Y10 F100'],
  ['fanuc', 'G38.3 X30 Y[[1+2] F100', 'G38.3 X30 Y10 F100'],
  ['fanuc', 'G38.4 X30 Y[ABC] F100', 'G38.4 X30 Y10 F100'],
  ['fanuc', 'G38.5 X30 Y[2*] F100', 'G38.5 X30 Y10 F100'],
  ['fanuc', 'G33 X30 Y[ABC] F1', 'G33 X30 Y10 F1'],
  ['fanuc', 'G5 I0 J10 P0 Q-10 X30 Y[2*]', 'G5 I0 J10 P0 Q-10 X30 Y10'],
  ['fanuc', 'G5.1 I5 J5 X30 Y[[1+2]', 'G5.1 I5 J5 X30 Y10'],
  ['haas', 'G31 X30 Y[2*] F100', 'G31 X30 Y10 F100'],
  ['haas', 'G38.2 X30 Y[[1+2] F100', 'G38.2 X30 Y10 F100'],
  ['haas', 'G33 X30 Y[2*] F1', 'G33 X30 Y10 F1'],
  ['haas', 'G05.1 I5 J5 X30 Y[ABC]', 'G05.1 I5 J5 X30 Y10'],
];

/** [방언, 바른 블록이어도 사이클을 끄지 않았을 깨진 줄 — 좌표 없는 G5·G5.1, 좌표나 표 밖 G가 주석·`;` 뒤에만 든 줄] */
const KEEP: [D, string][] = [
  ['fanuc', 'G5 P[ABC]'],
  ['fanuc', 'G5.1 Q[2*]'],
  ['fanuc', 'G5 P[2*] (X30 Y10)'],
  ['fanuc', 'G5 P[[1+2] ; X30'],
  ['fanuc', 'X30 Y[2*] (G31)'],
  ['fanuc', 'X30 Y[[1+2] ; G33'],
  ['haas', 'X30 Y[2*] (G38.2)'],
  ['haas', 'G05 P[ABC]'],
];

describe('앞 고정 사이클 뒤 표 밖 이동 꼴 G(G31·G38.x·G33·좌표 든 G5·G5.1) 블록을 못 읽으면 모달 사이클을 끔(471차)', () => {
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

  it.each(BAD)('② %s 대조: `%s`를 바르게 쓴 `%s`는 사이클을 끔 — 구멍은 첫 G81 하나·알림 0', (d, _bad, good) => {
    const p = run(head + ON + good + '\n' + AFTER, d);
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

  it.each([
    ['fanuc', 'G5 P10000'],
    ['fanuc', 'G5.1 Q1'],
    ['haas', 'G05 P10000'],
  ] as [D, string][])('④ %s 대조: 좌표 없는 바른 `%s`(고속·AI 모드 켜기)는 사이클을 끄지 않음 — 뒤 줄 구멍 그대로', (d, good) => {
    const p = run(head + ON + good + '\n' + AFTER, d);
    expect(holeXs(p).slice(-2)).toEqual([
      [30, -5],
      [40, -5],
    ]);
    expect(unread(p)).toHaveLength(0);
  });

  it.each(['fanuc', 'haas'] as D[])('⑤ %s 대조: 앞 사이클 없이 깨진 `G38.2 X30 Y[2*]` — 구멍 0·알림 하나', (d) => {
    const p = run(head + 'G38.2 X30 Y[2*] F100\nX40 Y10\nG0 Z50\n', d);
    expect(p.holes.count).toBe(0);
    expect(unread(p)).toHaveLength(1);
  });
});
