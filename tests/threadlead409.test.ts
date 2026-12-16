/**
 * 409차 — 나사 깎기 리드(F·K·피치)가 0·음수·비유한일 때(407·408차가 두 번 미룬 것 — 시험으로 먼저 봄).
 * 첫 셈 0: 이 뷰어는 나사를 XZ 단면(선반)·끝점까지 이송 직선(밀링 G33)으로 그려 리드가 그림에 들지 않는다.
 * - Fanuc 선반 G32·G92·G76(두 블록)·Haas G76(한 블록)·Fanuc 밀링 G33: F0·F-1.5도 F1.5와 같은 그림, 일반 경고
 *   「이송 속도(F) 없이 절삭 이동 — 시간 계산에서 뺌」으로 알리고 시간은 `f > 0` 가드로 유한(emitter.ts).
 * - 비유한 F(`F[1/0]`)는 「읽을 수 없는 블록 — 값이 유한한 수가 아님」으로 그 블록을 빼고 알림.
 * - LinuxCNC G33 K·G76 P, Siemens G33 K: 피치가 그림에 들지 않아 0·음수도 같은 그림. 523차부터 이송이 피치 × 회전수라 0이면 F 리드와 같이 시간에서 빼고 알린다(음수는 크기만).
 * - Heidenhain 나사 밀링 262: Q239 = 0(정해지지 않은 Q 포함)은 「Q239 값이 없어 해석하지 못함」으로 그리지 않음.
 * 이 시험은 그것을 가드로 굳힌다(말없이 다른 그림·빠짐·끝나지 않음이 생기면 실패).
 */
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { parseHeidenhain } from '../src/heidenhain';
import { parseForView } from '../src/app/payload';

type P = { moves: { points: ArrayLike<number>; count: number }; warnings?: string[]; warnItems?: { text: string }[]; stats: { time: number } };
const NOFEED = '이송 속도(F) 없이 절삭 이동 — 시간 계산에서 뺌';
const G33LINE = '나사 깎기(G33)는 끝점까지 이송 직선으로 그림';
const NONFINITE = '읽을 수 없는 블록 — 값이 유한한 수가 아님(0으로 나눔·넘침)';
const Q239 = 'CYCL DEF 262: Q239 값이 없어 해석하지 못함';

const strip = (w: string): string => w.replace(/^\d+번 줄: /, '');
const look = (p: P) => ({
  pts: Array.from(p.moves.points, (v) => Math.round(v * 1e4) / 1e4 + 0),
  n: p.moves.count,
  warns: (p.warnings ?? (p.warnItems ?? []).map((w) => w.text)).map(strip),
  time: p.stats.time,
});
const lathe = (d: 'fanuc' | 'haas' | 'linuxcnc', body: string[]): P =>
  parseGcode(['G21', 'G97 S500 M3', 'G0 X30 Z5', ...body, 'G0 X40 Z20', 'M30'].join('\n') + '\n', { dialect: d, lathe: true }) as unknown as P;
const mill = (d: 'fanuc' | 'linuxcnc', body: string[]): P =>
  parseGcode(['G21 G17 G90', 'S500 M3', 'G0 X0 Y0 Z5', ...body, 'G0 Z5', 'M30'].join('\n') + '\n', { dialect: d }) as unknown as P;
const siemens = (body: string[]): P => {
  const t = ['G18 G71 G90', 'S500 M3', 'G0 X30 Z5', ...body, 'G0 X40 Z20', 'M30'].join('\n') + '\n';
  return parseForView('v.mpf', new TextEncoder().encode(t), { dialect: 'siemens', lathe: true } as never).nc as unknown as P;
};
const heidenhain = (q: string): P =>
  parseHeidenhain(`%T G71 *
N10 G99 T1 L+0 R+3 *
N20 T1 G17 S3000 *
N30 G00 G40 G90 X+10 Y+20 Z+100 *
N40 G262 Q335=10 Q239=${q} Q201=-16 Q355=0 Q253=750 Q351=+1 Q200=2 Q203=+30 Q204=50 Q207=500 *
N50 G79 *
N60 G00 Z+100 *
N99999999 %T G71 *
`) as unknown as P;

/** F 리드: 0·음수도 같은 그림, 경고는 바른 리드의 경고 + NOFEED 하나, 시간 유한 */
const FEED_LEAD: [string, (f: string) => P, number][] = [
  ['Fanuc 선반 G32', (f) => lathe('fanuc', ['G0 X19', `G32 Z-20 F${f}`, 'G0 X30']), 4],
  ['Fanuc 선반 G92 나사 단순 사이클', (f) => lathe('fanuc', [`G92 X19 Z-20 F${f}`]), 5],
  ['Fanuc 선반 G76 두 블록', (f) => lathe('fanuc', ['G76 P010060 Q100 R0.05', `G76 X17.4 Z-20 P1300 Q400 F${f}`]), 45],
  ['Haas 선반 G76 한 블록', (f) => lathe('haas', [`G76 X17.4 Z-20 K1.3 D0.4 F${f}`]), 45],
  ['Fanuc 밀링 G33', (f) => mill('fanuc', [`G33 Z-20 F${f}`]), 2],
];

/** K·P 피치: 그림에 들지 않아 0·음수도 같은 그림, 0은 이송을 몰라 NOFEED(523차) */
const PITCH: [string, (k: string) => P][] = [
  ['LinuxCNC 밀링 G33 K', (k) => mill('linuxcnc', [`G33 Z-20 K${k}`])],
  ['LinuxCNC 선반 G76 P', (k) => lathe('linuxcnc', ['G0 X10 Z5', `G76 P${k} Z-20 I-1 J0.2 K1.3`])],
  ['Siemens 선반 G33 K', (k) => siemens(['G0 X19', `G33 Z-20 K${k}`, 'G0 X30'])],
];

describe('나사 리드 0·음수·비유한(409차)', () => {
  for (const [name, run, n] of FEED_LEAD) {
    it(`${name}: F0·F-1.5도 같은 그림 + 「이송 속도(F) 없이」 알림, 시간 유한`, () => {
      const base = look(run('1.5'));
      expect(base.n).toBe(n);
      expect(base.warns).not.toContain(NOFEED);
      for (const f of ['0', '-1.5', '-0']) {
        const v = look(run(f));
        expect(v.pts, `${name} F${f}`).toEqual(base.pts);
        expect(v.warns, `${name} F${f}`).toEqual([...base.warns, NOFEED]);
        expect(Number.isFinite(v.time) && v.time >= 0 && v.time < base.time, `${name} F${f} 시간 ${v.time}`).toBe(true);
      }
    });
  }

  it('비유한 리드 F[1/0]은 그 블록을 빼고 「값이 유한한 수가 아님」으로 알림', () => {
    const v = look(lathe('fanuc', ['G0 X19', 'G32 Z-20 F[1/0]', 'G0 X30']));
    expect(v.warns).toContain(NONFINITE);
    expect(v.n).toBe(3);
    expect(v.pts.every(Number.isFinite)).toBe(true);
    expect(Number.isFinite(v.time)).toBe(true);
  });

  for (const [name, run] of PITCH) {
    it(`${name}0·음수도 바른 피치와 같은 그림, 음수는 같은 시간·0은 이송을 모른다고 알림`, () => {
      const base = look(run('1.5'));
      expect(base.n).toBeGreaterThan(1);
      for (const k of ['0', '-1.5']) {
        const v = look(run(k));
        expect(v.pts, `${name}${k}`).toEqual(base.pts);
        expect(v.warns, `${name}${k}`).toEqual(k === '0' ? [...base.warns, NOFEED] : base.warns);
        expect(k === '0' ? v.time < base.time : v.time === base.time, `${name}${k}`).toBe(true);
      }
    });
  }

  it('Fanuc 밀링 G33은 바른 리드에서도 이송 직선으로 그린다고 알림(옛 동작)', () => {
    expect(look(mill('fanuc', ['G33 Z-20 F1.5'])).warns).toEqual([G33LINE]);
  });

  it('Heidenhain 262: Q239 = 0·정해지지 않은 Q는 그리지 않고 알림, 음수는 왼 나사(알림 없음)', () => {
    const base = look(heidenhain('+1.5'));
    expect(base.warns).toEqual([]);
    expect(base.n).toBe(7);
    for (const q of ['+0', '-0', 'Q9']) {
      const v = look(heidenhain(q));
      expect(v.warns, `Q239=${q}`).toEqual([Q239]);
      expect(v.n, `Q239=${q}`).toBeLessThan(base.n);
    }
    const left = look(heidenhain('-1.5'));
    expect(left.warns).toEqual([]);
    expect(left.n).toBe(base.n);
    expect(left.pts).not.toEqual(base.pts);
  });
});
