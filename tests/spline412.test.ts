/**
 * 412차 — 스플라인 보간의 규격 밖 값(차수·매듭·무게)이 무엇을 그리는지 시험으로 본 결과(고치기 전 코드):
 * - Siemens `BSPLINE`·`ASPLINE`·`CSPLINE`은 「가공 모양에 영향 없는 낱말」 목록(`IGNORE_WORDS`)에 들어 말없이 버려졌다 — 뒤 점들이
 *   앞 이동 꼴(G1이면 꺾은선, G0이면 빨리 감기)로 그려지고 경고 0(SD·PW·PL을 함께 쓰면 그 셋만 「낱말 무시함」).
 *   SD 0·음수·6, PW 0·음수, PL 0·음수도 같은 그림(낱말이 버려지니 값과 상관없음).
 * - 이미 알림(가드로 굳힘): Fanuc `G6.2`(「지원하지 않는 G6.2」), Heidenhain `SPL`(「알 수 없는 블록 'SPL'」),
 *   LinuxCNC `G5.2` 가중치 P ≤ 0·계수 L이 2 이상 정수 아님(「G5.2 NURBS: … — 조정점을 직선으로 이음」).
 * 고침: 스플라인 낱말 셋을 무시 목록에서 빼 있는 틀 「Siemens 낱말 '{0}'은(는) 무시함」으로 알린다. 그림은 그대로(점을 직선으로 이음 —
 * 스플라인으로 그리기는 README 남은 일).
 */
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { parseHeidenhain } from '../src/heidenhain';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';

type P = { moves: { points: ArrayLike<number>; count: number; kind: ArrayLike<number> }; warnings?: string[]; warnItems?: { text: string }[] };
const strip = (w: string): string => w.replace(/^\d+번 줄: /, '');
const look = (p: P) => ({
  pts: Array.from(p.moves.points, (v) => Math.round(v * 1e4) / 1e4 + 0),
  kind: Array.from(p.moves.kind).slice(0, p.moves.count),
  n: p.moves.count,
  warns: (p.warnings ?? (p.warnItems ?? []).map((w) => w.text)).map(strip),
});
const siemens = (body: string[]) => look(parseSiemens(makeSource(['G17 G90 G71', ...body, 'M30'].join('\n') + '\n')) as unknown as P);
const IGNORED = (w: string): string => `Siemens 낱말 '${w}'은(는) 무시함`;

const B = (sd: string, a = '', b = ''): string[] => ['G0 X0 Y0 Z5', 'G1 Z0 F100', `BSPLINE ${sd}`.trim(), `X10 Y20 ${a}`.trim(), `X20 Y-10 ${b}`.trim(), 'X30 Y10', 'G1 X40 Y10'];

/** 알릴 것: [이름, 본문, 스플라인 낱말] — 그림은 그 낱말을 뺀 프로그램과 같다(점을 직선으로 이음) */
const ALERT: [string, string[], string][] = [
  ['BSPLINE만(기본 SD 3)', B(''), 'BSPLINE'],
  ['BSPLINE SD=3 PL=1(규격 안)', B('SD=3', 'PL=1', 'PL=1'), 'BSPLINE'],
  ['BSPLINE SD=0', B('SD=0'), 'BSPLINE'],
  ['BSPLINE SD=-1', B('SD=-1'), 'BSPLINE'],
  ['BSPLINE SD=6(5 넘음)', B('SD=6'), 'BSPLINE'],
  ['BSPLINE PW=0', B('SD=3', 'PW=0'), 'BSPLINE'],
  ['BSPLINE PW=-1', B('SD=3', 'PW=-1'), 'BSPLINE'],
  ['BSPLINE PL=0', B('SD=3', 'PL=0'), 'BSPLINE'],
  ['BSPLINE PL=-1', B('SD=3', 'PL=-1'), 'BSPLINE'],
  ['ASPLINE', ['G0 X0 Y0 Z5', 'G1 Z0 F100', 'ASPLINE', 'X10 Y20', 'X20 Y-10', 'X30 Y10', 'G1 X40 Y10'], 'ASPLINE'],
  ['CSPLINE', ['G0 X0 Y0 Z5', 'G1 Z0 F100', 'CSPLINE', 'X10 Y20', 'X20 Y-10', 'X30 Y10', 'G1 X40 Y10'], 'CSPLINE'],
  ['G0 뒤 BSPLINE(점이 빨리 감기로 그려짐)', ['G0 X0 Y0 Z0', 'BSPLINE SD=3 F100', 'X10 Y20', 'X20 Y-10', 'X30 Y10', 'G1 X40 Y10'], 'BSPLINE'],
  ['같은 블록에 BSPLINE과 점', ['G0 X0 Y0 Z5', 'G1 Z0 F100', 'BSPLINE X10 Y20', 'X20 Y-10', 'X30 Y10', 'G1 X40 Y10'], 'BSPLINE'],
];

describe('412차 — Siemens 스플라인 낱말(BSPLINE·ASPLINE·CSPLINE)을 말없이 버리지 않고 알림', () => {
  it.each(ALERT)('%s: 「낱말 무시함」 알림 하나, 그림은 낱말을 뺀 프로그램과 같음', (_n, body, word) => {
    const r = siemens(body);
    expect(r.warns.filter((w) => w.startsWith(IGNORED(word)))).toHaveLength(1);
    const plain = siemens(body.map((l) => l.replace(/\b[ABC]SPLINE\b/, '').trim()).filter((l) => l !== ''));
    expect(plain.warns.some((w) => w.includes('SPLINE'))).toBe(false);
    expect({ pts: r.pts, kind: r.kind, n: r.n }).toEqual({ pts: plain.pts, kind: plain.kind, n: plain.n });
  });

  it('여러 번 써도 낱말마다 알림 하나, 낱말이 다르면 따로 — 539차: 알림 하나에 난 줄을 모두(전에는 warnOnce로 처음 줄만)', () => {
    const body = ['G0 X0 Y0 Z5', 'G1 Z0 F100', 'BSPLINE', 'X10 Y20', 'X20 Y-10', 'G1 X30', 'BSPLINE', 'X40 Y10', 'ASPLINE', 'X50 Y0', 'G1 X60'];
    const r = siemens(body);
    expect(r.warns.filter((w) => w.startsWith(IGNORED('BSPLINE')))).toEqual([`${IGNORED('BSPLINE')} (모두 2번)`]);
    expect(r.warns.filter((w) => w.startsWith(IGNORED('ASPLINE')))).toEqual([IGNORED('ASPLINE')]);
    const p = parseSiemens(makeSource(['G17 G90 G71', ...body, 'M30'].join('\n') + '\n'));
    expect((p.warningItems ?? []).map((w) => [w.text, w.lines])).toEqual([
      [IGNORED('BSPLINE'), [3, 7]],
      [IGNORED('ASPLINE'), [9]],
    ]);
  });

  it('스플라인이 아닌 무시 낱말(BTAN·POLY·SOFT·G642)은 그대로 조용함', () => {
    const r = siemens(['G0 X0 Y0 Z5', 'SOFT G642', 'G1 Z0 F100', 'BTAN', 'POLY X10 Y20', 'G1 X20']);
    expect(r.warns).toEqual([]);
  });
});

describe('412차 — 이미 알리는 스플라인 자리(가드)', () => {
  const g = (d: 'fanuc' | 'linuxcnc', body: string[]) => look(parseGcode(['G21 G17 G90', ...body, 'M30'].join('\n') + '\n', { dialect: d }) as unknown as P);
  const G62 = ['G0 X0 Y0 Z5', 'G1 Z0 F100', 'G6.2 P4 K0 X0 Y0 R1', 'K0 X10 Y20 R1', 'K0 X20 Y-10 R1', 'K0 X30 Y10 R1', 'K1', 'K1', 'K1', 'K1', 'G1 X40 Y10'];

  it.each([
    ['규격 안', G62],
    ['무게 R0', G62.map((l) => l.replace('R1', 'R0'))],
    ['차수 P0', G62.map((l) => l.replace('P4', 'P0'))],
    ['줄어드는 매듭', G62.map((l, i) => (i === 9 ? 'K0' : l))],
  ])('Fanuc G6.2 %s: 「지원하지 않는 G6.2」', (_n, body) => {
    expect(g('fanuc', body).warns).toContain('지원하지 않는 G6.2');
  });

  it.each([
    ['가중치 P0', 'G5.2 X10 Y20 P0 L3', '가중치 P0이(가) 0보다 크지 않음'],
    ['가중치 P-1', 'G5.2 X10 Y20 P-1 L3', '가중치 P-1이(가) 0보다 크지 않음'],
    ['계수 L1', 'G5.2 X10 Y20 P1 L1', '계수 L1이(가) 2 이상의 정수가 아님'],
    ['계수 L2.5', 'G5.2 X10 Y20 P1 L2.5', '계수 L2.5이(가) 2 이상의 정수가 아님'],
  ])('LinuxCNC G5.2 %s: 직선으로 이으며 알림', (_n, first, why) => {
    const r = g('linuxcnc', ['G0 X0 Y0 Z5', 'G1 Z0 F100', first, 'X20 Y-10 P1', 'X30 Y10 P1', 'G5.3', 'G1 X40 Y10']);
    expect(r.warns).toContain(`G5.2 NURBS: ${why} — 조정점을 직선으로 이음`);
  });

  it('Heidenhain SPL: 「알 수 없는 블록 \'SPL\'」', () => {
    const t = ['BEGIN PGM T MM', 'TOOL CALL 1 Z S1000', 'L X+0 Y+0 Z+5 R0 FMAX', 'L Z+0 F100', 'SPL X+30 Y+10 Z+0 K3X+0 K2X+0 K1X+30 K3Y+0 K2Y+0 K1Y+10 F100', 'L X+40 Y+10', 'END PGM T MM'];
    expect(look(parseHeidenhain(t.join('\n') + '\n') as unknown as P).warns).toContain("알 수 없는 블록 'SPL'");
  });
});
