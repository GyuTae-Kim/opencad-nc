/**
 * 410차 — 첫 이동 뒤 `G10 L2`·`L20`으로 지금 그림의 기준 작업 좌표계(처음 고른 G54 등, 고른 적이 없으면 지금 좌표계) 값을 바꾸면
 * 그림 좌표(`updateOff` — 지금 좌표계 값 − 기준 값 + G92 + G52)가 바뀐 몫을 옮기지 않아, 뒤 길이 경고 없이 옛 원점에 그려졌다(409차 셈 1).
 * 옮길지는 사용자 결정 거리라 그림은 그대로 두고 알림만 더한다.
 * - 알림: 첫 이동 뒤 기준 좌표계 값이 바뀔 때(L2·L20, LinuxCNC P0 = 지금 좌표계, 지금이 G55여도 기준 G54가 바뀌면).
 * - 알리지 않음: 첫 이동 전 G10(그림 시작 전에 값을 정함 — 옛 동작이 맞음)·기준이 아닌 좌표계·같은 값.
 * - 그림: 알린 G10 줄을 뺀 프로그램과 같음(옮기지 않음).
 */
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';

type D = 'fanuc' | 'linuxcnc';
type P = { moves: { points: ArrayLike<number>; count: number }; warnings?: string[]; warnItems?: { text: string }[] };
const MOVED = (w: string): string => `${w} 오프셋 값이 첫 이동 뒤에 바뀜 — 바뀐 몫만큼 옮기지 않고 그림`;
const PART = '첫 이동 뒤에 바뀜';

const strip = (w: string): string => w.replace(/^\d+번 줄: /, '');
const run = (d: D, body: string[]) => {
  const p = parseGcode(['G21 G17 G90', ...body, 'M30'].join('\n') + '\n', { dialect: d }) as unknown as P;
  return {
    pts: Array.from(p.moves.points, (v) => Math.round(v * 1e4) / 1e4 + 0),
    n: p.moves.count,
    warns: (p.warnings ?? (p.warnItems ?? []).map((w) => w.text)).map(strip),
  };
};

/** 알릴 것: [이름, 방언, 본문(끝에서 둘째 줄이 알릴 G10), 기준 좌표계 이름] */
const ALERT: [string, D, string[], string][] = [
  ['Fanuc G54 길 뒤 G10 L2 P1 Y5', 'fanuc', ['G54 G0 X0 Y0 Z5', 'G1 X10 F100', 'G10 L2 P1 Y5', 'G1 X20'], 'G54'],
  ['좌표계를 고르지 않은 프로그램 — 지금 좌표계(G54)가 기준', 'fanuc', ['G0 X0 Y0 Z5', 'G1 X10 F100', 'G10 L2 P1 Y5', 'G1 X20'], 'G54'],
  ['LinuxCNC G10 L2 P0(지금 좌표계)', 'linuxcnc', ['G54 G0 X0 Y0 Z5', 'G1 X10 F100', 'G10 L2 P0 Y5', 'G1 X20'], 'G54'],
  ['LinuxCNC G10 L20 P1(지금 자리가 X0이 되게)', 'linuxcnc', ['G54 G0 X0 Y0 Z5', 'G1 X10 F100', 'G10 L20 P1 X0', 'G1 X20'], 'G54'],
  [
    '지금이 G55여도 기준 G54 값이 바뀜',
    'fanuc',
    ['G10 L2 P2 X100', 'G54 G0 X0 Y0 Z5', 'G55 G0 X0 Y0', 'G1 X10 F100', 'G10 L2 P1 Y5', 'G1 X20'],
    'G54',
  ],
  ['처음 고른 G55가 기준', 'fanuc', ['G55 G0 X0 Y0 Z5', 'G1 X10 F100', 'G10 L2 P2 Y5', 'G1 X20'], 'G55'],
];

/** 알리지 않을 것: 옛 동작이 맞음 */
const QUIET: [string, D, string[]][] = [
  ['첫 이동 전 G10 L2 P1(그림 시작 전에 값을 정함)', 'fanuc', ['G10 L2 P1 Y5', 'G54 G0 X0 Y0 Z5', 'G1 X10 F100', 'G1 X20']],
  ['첫 이동 전 LinuxCNC G10 L20', 'linuxcnc', ['G10 L20 P1 X5', 'G54 G0 X0 Y0 Z5', 'G1 X10 F100', 'G1 X20']],
  ['기준이 아닌 좌표계(G55) 값', 'fanuc', ['G54 G0 X0 Y0 Z5', 'G1 X10 F100', 'G10 L2 P2 Y5', 'G55 G1 X20']],
  ['기준 좌표계에 같은 값을 다시 줌', 'fanuc', ['G10 L2 P1 Y5', 'G54 G0 X0 Y0 Z5', 'G1 X10 F100', 'G10 L2 P1 Y5', 'G1 X20']],
];

describe('410차 — 첫 이동 뒤 기준 작업 좌표계 값 바꿈은 알림(그림은 그대로)', () => {
  it.each(ALERT)('%s: 알림 하나, 그림은 그 G10 줄을 뺀 것과 같음', (_n, d, body, wcs) => {
    const got = run(d, body);
    expect(got.warns.filter((w) => w === MOVED(wcs))).toHaveLength(1);
    expect(got.warns.filter((w) => w.includes(PART))).toHaveLength(1);
    const plain = run(
      d,
      body.filter((_b, i) => i !== body.length - 2),
    );
    expect(got.n).toBe(plain.n);
    expect(got.pts).toEqual(plain.pts);
  });

  it.each(QUIET)('%s: 알리지 않음', (_n, d, body) => {
    const got = run(d, body);
    expect(got.n).toBeGreaterThan(0);
    expect(got.warns.filter((w) => w.includes(PART))).toEqual([]);
  });

  it('기준 좌표계 G10 뒤 길은 옛 원점(Y0)에 그대로 — 옮기지 않음', () => {
    const got = run('fanuc', ['G54 G0 X0 Y0 Z5', 'G1 X10 F100', 'G10 L2 P1 Y5', 'G1 X20']);
    expect(got.pts.slice(-3)).toEqual([20, 0, 5]);
  });
});
