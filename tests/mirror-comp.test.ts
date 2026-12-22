// 47차: 대칭 아래 반경 보정 쪽. 표시 좌표의 이동은 이미 대칭된 것이므로, 한 축(평면 안) 대칭이면 보정 경로를 프로그램의 반대쪽으로 계산해
// 프로그램 좌표에서 G41/G42로 계산한 공구 중심 경로를 대칭한 것과 같게 한다.
// - Siemens: SINUMERIK 840D sl / 828D Fundamentals 프로그래밍 설명서(6FC5398-1BP40-3BA1, 03/2013) 12.7절 349~350쪽 —
//   대칭이면 컨트롤러가 경로 보정 명령(G41/G42)과 원호 방향(G2/G3)을 새 가공 방향에 맞게 바꾼다.
// - Heidenhain: TNC 310 사용 설명서(4/2003) 8.6절 140쪽 사이클 8 — 한 축 대칭이면 가공 방향이 바뀌고, 두 축이면 그대로.
// - Fanuc 계열(G51.1·음수 배율): 공개 설명서 근거를 찾지 못해 프로그램 쪽 그대로 두고 알린다(535차부터 G51.1은 뒤집음 — 아래, 음수 배율은 그대로).
// - Haas 거울(G101·G51.1, 534차): Haas G 코드 설명(G101·G100 쪽)의 검색 요지 — 한 축 거울이면 컨트롤러가 G41/G42와 G02/G03을 바꾼다. 거울 없는 음수 배율은 그대로 알림.
// - Fanuc 계열 G51.1(535차): 검색 요지(Fanuc 프로그래밍 안내 글) — 한 축 거울이면 원호 보간·공구 지름 보정·좌표 회전의 방향이 바뀜. 설명서 글은 읽지 못해 결정(12-17 — 같은 뜻 같은 길).
// 윤곽은 직접 만든 합성 프로그램(설명서 예 1의 부프로그램 네 번 부르기 꼴만 따름)
import { describe, expect, it } from 'vitest';
import { ncCompPath, type NcCompPath } from '../src/comp';
import { parseGcode } from '../src/gcode';
import { parseHeidenhain } from '../src/heidenhain';
import type { NcProgram } from '../src/model';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';
import { languages, translate } from '../site/i18n.mjs';

const r6 = (v: number): number => Math.round(v * 1e6) / 1e6 + 0;
type Piece = { m: number; s: number[]; e: number[]; c: number[]; sw: number; arc: boolean };
const pieces = (c: NcCompPath): Piece[] => {
  const out: Piece[] = [];
  for (let k = 0; k < c.count; k++) {
    const p = Array.from(c.points.slice(k * 6, k * 6 + 6)).map(r6);
    out.push({ m: c.move[k]!, s: p.slice(0, 3), e: p.slice(3), c: Array.from(c.center.slice(k * 3, k * 3 + 3)).map(r6), sw: r6(c.sweep[k]!), arc: c.kind[k] === 1 });
  }
  return out;
};
/** 조각을 축별 부호(f)로 옮김: 대칭이 한 축(평면 안)이면 호 방향도 바뀐다 */
const flip = (ps: Piece[], f: number[], arcSign: number): Omit<Piece, 'm'>[] =>
  ps.map((p) => ({ s: p.s.map((v, a) => r6(v * f[a]!)), e: p.e.map((v, a) => r6(v * f[a]!)), c: p.arc ? p.c.map((v, a) => r6(v * f[a]!)) : p.c, sw: r6(p.sw * arcSign), arc: p.arc }));
const noMove = (ps: Piece[]): Omit<Piece, 'm'>[] => ps.map(({ m: _m, ...rest }) => rest);

const T5 = { 1: { radius: 5 } };
const sie = (frame: string, plane: 'G17' | 'G18' = 'G17'): NcProgram => {
  const [A, B, C] = plane === 'G17' ? ['X', 'Y', 'Z'] : ['Z', 'X', 'Y'];
  const text = `G71 ${plane} G90 G94\nT1 D1\nM6\nS1000 M3 F500\n${frame}\nG0 ${A}10 ${B}10 ${C}5\nG1 ${C}-2\nG41 G1 ${A}20 ${B}10\n${A}60\nG3 ${A}70 ${B}20 CR=10\nG1 ${B}50\n${A}20\n${B}10\nG40 G1 ${A}10 ${B}5\nG0 ${C}50\nM30\n`;
  return parseSiemens(makeSource(text), { initialPosition: [0, 0, 50], toolTable: T5 });
};

describe('대칭 아래 반경 보정 쪽(47차)', () => {
  it('Siemens MIRROR X0(한 축): 보정 경로는 대칭 없는 경로를 X로 대칭한 것(원호 방향도 바뀜), 구간에 mirror', () => {
    const base = pieces(ncCompPath(sie('')));
    const p = sie('MIRROR X0');
    expect(p.compRuns).toHaveLength(1);
    expect(p.compRuns![0]!.mirror).toBe(true);
    expect(p.compRuns![0]!.side).toBe(1);
    const c = ncCompPath(p);
    expect(c.warnings).toEqual([]);
    expect(noMove(pieces(c))).toEqual(flip(base, [-1, 1, 1], -1));
    expect(base.some((q) => q.arc)).toBe(true);
  });

  it('Siemens MIRROR Y0·G18의 MIRROR Z0(평면 안 한 축)도 뒤집고, 두 축(MIRROR X0 Y0)·공구 축(MIRROR Z0)·AMIRROR 두 번은 그대로', () => {
    const base = pieces(ncCompPath(sie('')));
    expect(noMove(pieces(ncCompPath(sie('MIRROR Y0'))))).toEqual(flip(base, [1, -1, 1], -1));
    const two = sie('MIRROR X0 Y0');
    expect(two.compRuns![0]!.mirror).toBeUndefined();
    expect(noMove(pieces(ncCompPath(two)))).toEqual(flip(base, [-1, -1, 1], 1));
    const tool = sie('MIRROR Z0');
    expect(tool.compRuns![0]!.mirror).toBeUndefined();
    expect(noMove(pieces(ncCompPath(tool)))).toEqual(flip(base, [1, 1, -1], 1));
    const twice = sie('AMIRROR X0\nAMIRROR X0');
    expect(twice.compRuns![0]!.mirror).toBeUndefined();
    expect(noMove(pieces(ncCompPath(twice)))).toEqual(noMove(base));
    // G18(Z/X 평면, 진입 Y): Z를 대칭하면 평면 안 한 축
    const b18 = pieces(ncCompPath(sie('', 'G18')));
    const m18 = sie('MIRROR Z0', 'G18');
    expect(m18.compRuns![0]!.mirror).toBe(true);
    expect(noMove(pieces(ncCompPath(m18)))).toEqual(flip(b18, [1, 1, -1], -1));
    // 회전과 함께여도 평면 안 방향으로 정한다(대칭 + 회전 = 여전히 한 축)
    expect(sie('MIRROR X0\nAROT RPL=30').compRuns![0]!.mirror).toBe(true);
  });

  it('Fundamentals 12.7절 예 1 꼴: 부프로그램을 MIRROR X0 → AMIRROR Y0 → MIRROR Y0로 네 번 — 한 축일 때만 보정 쪽을 바꿔 네 경로가 서로 대칭', () => {
    const L10 = '%_N_L10_SPF\nG0 X10 Y10 Z5\nG1 Z-2 F500\nG41 G1 X20 Y10\nX60\nG3 X70 Y20 CR=10\nG1 Y50\nX20\nY10\nG40 G1 X10 Y5\nG0 Z5\nM17\n';
    const text = `N5 T1 D1\nN6 M6\nN7 S1000 M3\nN10 G17 G54\nN20 L10\nN30 MIRROR X0\nN40 L10\nN50 AMIRROR Y0\nN60 L10\nN70 MIRROR Y0\nN80 L10\nN90 MIRROR\nN100 G0 X100 Y100 Z50\nN110 M30\n${L10}`;
    const p = parseSiemens(makeSource(text), { initialPosition: [0, 0, 50], toolTable: T5 });
    expect(p.compRuns!.map((r) => !!r.mirror)).toEqual([false, true, false, true]);
    const c = ncCompPath(p);
    expect(c.warnings).toEqual([]);
    const all = pieces(c);
    const byRun = p.compRuns!.map((r) => all.filter((q) => q.m >= r.first && q.m <= r.end));
    const f = [
      [1, 1, 1, 1],
      [-1, 1, 1, -1],
      [-1, -1, 1, 1],
      [1, -1, 1, -1],
    ];
    for (let k = 1; k < 4; k++) expect(noMove(byRun[k]!), `부르기 ${k + 1}`).toEqual(flip(byRun[0]!, f[k]!.slice(0, 3), f[k]![3]!));
  });

  it('보정 중에 대칭을 켜면 다음 이동부터 쪽을 바꾼 구간이 이어진다(보정 경로는 앞 구간 끝에서 이어짐)', () => {
    const text = 'G71 G17 G90 G94\nT1 D1\nM6\nS1000 M3 F500\nG0 X10 Y10 Z5\nG1 Z-2\nG41 G1 X20 Y10\nX60\nMIRROR X0\nG1 X-20 Y40\nX-60\nG40 G1 X-70 Y50\nM30\n';
    const p = parseSiemens(makeSource(text), { initialPosition: [0, 0, 50], toolTable: T5 });
    expect(p.compRuns!.map((r) => [r.first, r.end, !!r.mirror])).toEqual([
      [2, 4, false],
      [4, 6, true],
    ]);
    const ps = pieces(ncCompPath(p));
    const k = ps.findIndex((q) => q.m === 4);
    expect(k).toBeGreaterThan(0);
    expect(ps[k]!.s).toEqual(ps[k - 1]!.e);
  });

  it('Heidenhain 사이클 8: X(한 축)면 RL을 반대로 세어 대칭 경로, X Y(두 축)면 그대로', () => {
    const H = (cyc: string[]): NcProgram => {
      const ls = ['BEGIN PGM MIR MM', 'TOOL DEF 1 L+0 R+4', 'TOOL CALL 1 Z S3000 F500', ...cyc, 'L X+10 Y+10 Z+5 R0 FMAX', 'L Z-2 F500', 'L X+20 Y+10 RL', 'L X+60', 'CC X+60 Y+20', 'C X+70 Y+20 DR+', 'L Y+50', 'L X+20', 'L Y+10', 'L X+10 Y+5 R0', 'L Z+50 R0 FMAX', 'END PGM MIR MM'];
      return parseHeidenhain(ls.map((l, i) => `${i} ${l}`).join('\n') + '\n');
    };
    const base = pieces(ncCompPath(H([])));
    const one = H(['CYCL DEF 8.0 MIRROR IMAGE', 'CYCL DEF 8.1 X']);
    expect(one.compRuns![0]!.mirror).toBe(true);
    expect(noMove(pieces(ncCompPath(one)))).toEqual(flip(base, [-1, 1, 1], -1));
    const two = H(['CYCL DEF 8.0 MIRROR IMAGE', 'CYCL DEF 8.1 X Y']);
    expect(two.compRuns![0]!.mirror).toBeUndefined();
    expect(noMove(pieces(ncCompPath(two)))).toEqual(flip(base, [-1, -1, 1], 1));
  });

  it('음수 배율: 보정 쪽은 프로그램 그대로 두고 알림, 두 축은 알리지 않음 — Haas 거울(534차)·Fanuc 계열 G51.1(535차)은 뒤집음', () => {
    const F = (m: string, dialect: 'fanuc' | 'haas' = 'fanuc'): NcProgram =>
      parseGcode(`G21 G90 G17\nT1 M6\nS1000 M3\n${m}\nG0 X10 Y10 Z5\nG1 Z-2 F500\nG41 D1 G1 X20 Y10\nX60\nG3 X70 Y20 R10.\nG1 Y50\nX20\nY10\nG40 G1 X10 Y5\nG0 Z50\nM30`, { dialect, initialPosition: [0, 0, 50], toolTable: T5 });
    const W = '한 축 대칭(G51.1·음수 배율) 아래의 반경 보정(G41/G42) — 보정 쪽은 프로그램 그대로 셈(뒤집는 근거를 찾지 못함)';
    for (const p of [F('G51 X0 Y0 I-1. J1.'), F('G51 X0 Y0 I-1. J1.', 'haas')]) {
      expect(p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''))).toContain(W);
      expect(p.compRuns![0]!.mirror).toBeUndefined();
    }
    // 534차: Haas 거울은 쪽을 바꿔 대칭 경로(알림 없음)
    const haas = F('G51.1 Y0', 'haas');
    expect([haas.compRuns![0]!.mirror, haas.warnings.some((w) => w.includes('한 축 대칭'))]).toEqual([true, false]);
    expect(noMove(pieces(ncCompPath(haas)))).toEqual(flip(pieces(ncCompPath(F('', 'haas'))), [1, -1, 1], -1));
    // 535차: Fanuc 계열 G51.1도 쪽을 바꿔 대칭 경로(알림 없음)
    const fanuc = F('G51.1 X0');
    expect([fanuc.compRuns![0]!.mirror, fanuc.warnings.some((w) => w.includes('한 축 대칭'))]).toEqual([true, false]);
    expect(noMove(pieces(ncCompPath(fanuc)))).toEqual(flip(pieces(ncCompPath(F(''))), [-1, 1, 1], -1));
    expect(F('G51.1 X0 Y0').warnings.some((w) => w.includes('한 축 대칭'))).toBe(false);
    expect(F('G51.1 Z0').warnings.some((w) => w.includes('한 축 대칭'))).toBe(false);
    for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko')) expect(translate(W, code), code).not.toMatch(/[가-힣]/);
  });

  it('CYCLE72 + MIRROR X0 + _RL 42: 보정 구간이 대칭이라 46차의 "안쪽 원호" 거짓 경고가 없고, 경로는 대칭 없는 것의 대칭', () => {
    const C = (frame: string): NcProgram =>
      parseSiemens(makeSource(`G71 G17 G90 G94\nT1 D1\n${frame}\nG0 X0 Y0 Z20\nCYCLE72("K", 10, 0, 2, -6, 4, 1, 0.5, 500, 100, 1, 42, 1, 5, 900)\nG0 X0 Y0\nM30\n%_N_K_SPF\nG0 G90 X0 Y0\nG1 X40\nY40\nX0\nY0\nM17\n`), { initialPosition: [0, 0, 300], toolTable: { 1: { radius: 3 } } });
    const base = ncCompPath(C(''));
    const p = C('MIRROR X0');
    expect(p.compRuns!.every((r) => r.mirror)).toBe(true);
    const c = ncCompPath(p);
    expect(c.warnings.filter((w) => w.includes('안쪽 원호'))).toEqual([]);
    expect(noMove(pieces(c))).toEqual(flip(pieces(base), [-1, 1, 1], -1));
  });
});

describe('572차 기울인 작업 평면의 보정 경로', () => {
  // 네모를 왼쪽 보정으로 돌고 X축 둘레 30도 기울인 평면: 화면 = (x, y·cos30, y·sin30) — 기울이지 않은 같은 프로그램의 보정 경로를 그대로 돌린 것이어야 한다
  const box = 'G0 X-20 Y-20 Z0\nG41 D1 G1 X0 Y0 F100\nY30\nX30\nY0\nX0\nG40 X-20 Y-20';
  const s = Math.sin(Math.PI / 6);
  const c = Math.cos(Math.PI / 6);
  /** 1 mm 넘는 곧은 조각만(기운 평면의 모서리 호는 5도 조각) */
  const long = (p: NcProgram, turn = false): string[] =>
    pieces(ncCompPath(p, { defaultRadius: 5 }))
      .filter((q) => !q.arc && Math.hypot(...q.e.map((v, a) => v - q.s[a]!)) > 1)
      .map((q) => [q.s, q.e].map(([x, y, z]) => (turn ? [x!, y! * c - z! * s, y! * s + z! * c] : [x!, y!, z!]).map((v) => (Math.round(v * 1e4) / 1e4 + 0).toFixed(4)).join()).join(' → '));
  const mill = (on: string, off: string): NcProgram => parseGcode(`%\nO1\nG21 G90 G17 G94\nT1 M6\nS1000 M3\n${on}\n${box}\n${off}\nM30`, { initialPosition: [0, 0, 0], toolTable: T5 });
  const frame = (on: string): NcProgram => parseSiemens(makeSource(`G71 G17 G90 G94\nT1 D1\nM6\nS1000 M3\n${on}\n${box}\nM30`), { initialPosition: [0, 0, 0], toolTable: T5 });
  const tnc = (on: string): NcProgram =>
    parseHeidenhain(`0 BEGIN PGM C MM\n1 TOOL DEF 1 L+0 R+5\n2 TOOL CALL 1 Z S1000 F100\n${on}\nL X-20 Y-20 Z+0 R0 FMAX M3\nL X+0 Y+0 RL\nL Y+30\nL X+30\nL Y+0\nL X+0\nL X-20 Y-20 R0\n9 END PGM C MM`);

  it('G68.2·ROT X·PLANE 모두 기운 평면 안에서 옮긴다(전에는 화면 XY에 비친 길로 셈해 옆면이 엉뚱했다)', () => {
    const want = long(mill('G54', 'G54'), true);
    expect(want).toHaveLength(6);
    expect(want[1]).toBe('-5.0000,0.0000,0.0000 → -5.0000,25.9808,15.0000');
    expect(long(mill('G68.2 X0 Y0 Z0 I0 J30. K0', 'G69'))).toEqual(want);
    expect(long(frame('ROT X30'))).toEqual(want);
    expect(long(tnc('PLANE SPATIAL SPA+30 SPB+0 SPC+0 STAY'))).toEqual(want);
    // 모서리 호: 반지름 5로 이어진다(기운 평면 안)
    const p = pieces(ncCompPath(tnc('PLANE SPATIAL SPA+30 SPB+0 SPC+0 STAY')));
    const round = p.filter((q) => q.e[0]! > -4.99 && q.e[0]! < 0 && q.e[1]! > 30 * c);
    expect(round.length).toBeGreaterThan(10);
    for (const q of round) expect(Math.hypot(q.e[0]!, q.e[1]! / c - 30)).toBeCloseTo(5, 4);
  });

  it('기운 평면 안의 한 축 대칭은 그 안에서 뒤집힌다 — 프로그램의 왼쪽은 그대로 윤곽 바깥(전에는 비친 넓이의 부호로 정함)', () => {
    const p = tnc('PLANE SPATIAL SPA+90 SPB+0 SPC+0 STAY\nCYCL DEF 8.0\nCYCL DEF 8.1 X');
    const xs = pieces(ncCompPath(p)).flatMap((q) => [q.s, q.e]).filter((v) => v[2]! >= 0 && v[2]! <= 30);
    // 프로그램 X-5와 X35가 화면 X 5와 -35로
    expect([Math.max(...xs.map((v) => v[0]!)), Math.min(...xs.map((v) => v[0]!))]).toEqual([5, -35]);
  });
});

describe('573차 회전축을 감은 각의 보정 경로', () => {
  const box = 'G0 X-20. Y-20. Z20.\nG1 Z10. F100\nG41 D1 G1 X0 Y-10.\nY30.\nX40.\nY0\nX-10.\nG40 X-20. Y-20.\nG0 Z20.';
  const run = (b: string): NcProgram => parseGcode(`%\nO1\nG21 G90 G17 G94\nT1 M6\nS1000 M3\n${b}\nM30`, { initialPosition: [0, 0, 50], toolTable: { 1: { radius: 5 } }, rotary: true });
  /** 보정 경로의 끝점들 — 화면 좌표를 각만큼 거꾸로 돌려 프로그램 좌표로 */
  const ends = (p: NcProgram, axis = 0, deg = 0): number[][] => {
    const [i, j, t] = [(axis + 1) % 3, (axis + 2) % 3, (-deg * Math.PI) / 180];
    return pieces(ncCompPath(p)).map((q) => {
      const v = [...q.e] as number[];
      const [a, b] = [v[i]!, v[j]!];
      v[i] = a * Math.cos(t) - b * Math.sin(t);
      v[j] = a * Math.sin(t) + b * Math.cos(t);
      return v;
    });
  };
  const near = (a: number[][], b: number[][]): boolean => b.every((v) => a.some((q) => Math.hypot(...q.map((x, k) => x - v[k]!)) < 1e-6));

  it('A30·A90·A180·A-90·B90에서 각 0의 경로를 그대로 돌린 것과 같다(전에는 화면 XY로 셈해 옆면은 납작하고 밑면은 반대쪽이었다)', () => {
    const want = ends(run(box));
    expect(want.length).toBeGreaterThan(6);
    for (const [w, axis, deg] of [['A30.', 0, 30], ['A90.', 0, 90], ['A180.', 0, 180], ['A-90.', 0, -90], ['B90.', 1, 90], ['C90.', 2, 90]] as const) expect(near(ends(run(`G0 ${w}\n${box}`), axis, deg), want), w).toBe(true);
  });

  it('면마다 따로 켠 보정은 각각, 보정을 켠 채 돌리면 각이 멈춘 첫 이동부터 새 구간, 돌면서 깎는 동안은 앞 구간 그대로', () => {
    const c = ncCompPath(run(`${box}\nG0 A90.\n${box}\nG0 A0\n${box}`));
    expect(c.runs.map((r) => !!r.frame)).toEqual([false, true, false]);
    const held = ncCompPath(run('G0 X-20. Y-20. Z10.\nG41 D1 G1 X0 Y-10. F100\nY30.\nG0 Z20.\nG0 A90.\nG1 Z10.\nX40.\nG0 A0\nY0\nG40 X-20.'));
    expect(held.runs.map((r) => !!r.frame)).toEqual([false, true, false]);
    expect(ncCompPath(run('G0 X-20. Y-20. Z10.\nG41 D1 G1 X0 Y-10. F100\nY30. A10.\nX40. A20.\nG40 X-20. A30.')).runs.map((r) => !!r.frame)).toEqual([false]);
  });
});

/**
 * 574차: 감긴 각·기운 평면의 원호는 이미 짧은 직선 조각이라, 보정·모서리 다듬기가 조각마다 셈해 거짓 간섭 알림과 튀는 모서리가 났다 — 원래 원호 하나로.
 * 견주는 답은 같은 프로그램의 각 0(원호 그대로) 결과이고, 화면 좌표를 각만큼 거꾸로 돌려 프로그램 좌표에서 본다
 */
describe('574차 감긴 각·기운 평면의 원호는 하나로 셈한다', () => {
  const T4 = { 1: { radius: 4 } };
  const at = { initialPosition: [0, 0, 50] as [number, number, number], toolTable: T4 };
  const g = (on: string, b: string): NcProgram => parseGcode(`%\nO1\nG21 G90 G17 G94\nT1 M6\nS1000 M3\n${on}\n${b}\nM30`, { ...at, rotary: true });
  const s = (on: string, b: string): NcProgram => parseSiemens(makeSource(`G71 G17 G90 G94\nT1 D1\nM6\nS1000 M3\n${on}\n${b}\nM30`), { ...at, rotary: true });
  const tnc = (on: string, b: string): NcProgram => parseHeidenhain(`0 BEGIN PGM C MM\n1 TOOL DEF 1 L+0 R+4\n2 TOOL CALL 1 Z S1000 F100\n${on}\n${b}\n99 END PGM C MM`);
  const back = (v: readonly number[], axis: number, deg: number): number[] => {
    const [i, j, t] = [(axis + 1) % 3, (axis + 2) % 3, (-deg * Math.PI) / 180];
    const q = [...v];
    q[i] = v[i]! * Math.cos(t) - v[j]! * Math.sin(t);
    q[j] = v[i]! * Math.sin(t) + v[j]! * Math.cos(t);
    return q;
  };
  /** 점에서 각 0 조각들(XY 평면의 직선·원호, 나선은 높이도)까지 */
  const away = (v: number[], ps: Piece[]): number =>
    Math.min(
      ...ps.map((p) => {
        let f: number;
        const at = (k: number): number[] => {
          if (!p.arc) return p.s.map((x, a) => x + (p.e[a]! - x) * k);
          const [r, t] = [Math.hypot(p.s[0]! - p.c[0]!, p.s[1]! - p.c[1]!), Math.atan2(p.s[1]! - p.c[1]!, p.s[0]! - p.c[0]!) + p.sw * k];
          return [p.c[0]! + r * Math.cos(t), p.c[1]! + r * Math.sin(t), p.s[2]! + (p.e[2]! - p.s[2]!) * k];
        };
        if (p.arc) {
          const a = (Math.atan2(v[1]! - p.c[1]!, v[0]! - p.c[0]!) - Math.atan2(p.s[1]! - p.c[1]!, p.s[0]! - p.c[0]!)) * Math.sign(p.sw);
          f = (((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / Math.abs(p.sw);
        } else {
          const d = p.e.map((x, a) => x - p.s[a]!);
          const l = d.reduce((q, x) => q + x * x, 0);
          f = l ? d.reduce((q, x, a) => q + x * (v[a]! - p.s[a]!), 0) / l : 0;
        }
        return Math.min(...[f, 0, 1].filter((k) => k >= 0 && k <= 1).map((k) => Math.hypot(...at(k).map((x, a) => x - v[a]!))));
      }),
    );
  const same = (p: NcProgram, p0: NcProgram, axis: number, deg: number, what: string): void => {
    const [c, c0] = [ncCompPath(p), ncCompPath(p0)];
    const [q, q0] = [pieces(c), pieces(c0)];
    const ends = q.flatMap((x) => [x.s, x.e]).map((v) => back(v, axis, deg));
    // 조각의 끝점은 모두 각 0의 경로 위에 있고, 각 0의 끝점은 모두 조각의 끝점이다
    expect(Math.max(...ends.map((v) => away(v, q0))), what).toBeLessThan(1e-4);
    for (const w of q0) expect(Math.min(...ends.map((v) => Math.hypot(...v.map((x, a) => x - w.e[a]!)))), `${what} ${w.e.join()}`).toBeLessThan(1e-4);
    const said = (w: string[]): string[] => w.map((x) => x.replace(/^\d+번 줄: /, ''));
    expect(said(c.warnings), what).toEqual(said(c0.warnings));
    // 조각의 이동 번호는 그 줄의 이동(차례대로)
    expect(q.every((x, k) => !k || x.m >= q[k - 1]!.m), what).toBe(true);
  };
  const ANGLES = [['A30.', 0, 30], ['A90.', 0, 90], ['A180.', 0, 180], ['B-35.', 1, -35], ['C40.', 2, 40]] as const;
  const path = (cut: string): string => `G0 X-30. Y0\nG1 Z10. F100\n${cut}\nG0 Z30.`;

  const SHAPES: Record<string, string> = {
    '바깥 원호(리드의 예)': 'G41 D1 G1 X-20. Y20.\nG1 X20. Y20.\nG2 X40. Y20. R12.\nG1 X60. Y20.\nG40 G1 X80. Y0',
    '접하는 둥글리기': 'G41 D1 G1 X-20. Y20.\nG1 X20.\nG2 X30. Y10. R10.\nG1 Y-20.\nG3 X40. Y-30. R10.\nG1 X60.\nG40 G1 X80. Y0',
    '온 원 바깥': 'G41 D1 G1 X-20. Y0\nG2 X-20. Y0 I20. J0\nG40 G1 X-40. Y0',
    '온 원 안': 'G41 D1 G1 X-20. Y0\nG3 X-20. Y0 I20. J0\nG40 G1 X-10. Y0',
    나선: 'G41 D1 G1 X-20. Y0\nG2 X20. Y0 I20. J0 Z5.\nG2 X-20. Y0 I-20. J0 Z0\nG40 G1 X-40. Y0',
    '반지름이 공구보다 작은 안쪽 원호': 'G41 D1 G1 X-20. Y20.\nG1 X20.\nG3 X23. Y23. R3.\nG1 Y40.\nG40 G1 X0 Y60.',
    '원호로 들어가고 나오기': 'G41 D1 G1 X-20. Y-10.\nG3 X-10. Y0 R10.\nG1 X20.\nG3 X30. Y10. R10.\nG40 G1 X40. Y30.',
  };
  it.each(Object.entries(SHAPES))('%s — 다섯 각과 G68.2·ROT X·ROT X + AROT Z가 각 0과 같은 경로·같은 알림', (name, cut) => {
    const p0 = g('G54', path(cut));
    for (const [w, axis, deg] of ANGLES) same(g(`G0 ${w}`, path(cut)), p0, axis, deg, `${name} ${w}`);
    same(g('G68.2 X0 Y0 Z0 I0 J30. K0', path(cut)), p0, 0, 30, `${name} G68.2`);
    const cs = path(cut).replace(/\bR(\d+)\./g, 'CR=$1');
    same(s('ROT X30', cs), s('', cs), 0, 30, `${name} ROT X30`);
    same(s('ROT X30\nAROT Z20', cs), s('ROT Z20', cs), 0, 30, `${name} ROT X30 AROT Z20`);
  });

  it('리드의 예는 어느 각에서나 알림이 없고, 반지름이 공구보다 작은 원호의 진짜 알림은 그대로 뜬다', () => {
    for (const on of ['G54', 'G0 A30.', 'G0 A90.', 'G68.2 X0 Y0 Z0 I0 J30. K0']) {
      expect(ncCompPath(g(on, path(SHAPES['바깥 원호(리드의 예)']!))).warnings, on).toEqual([]);
      expect(ncCompPath(g(on, path(SHAPES['반지름이 공구보다 작은 안쪽 원호']!))).warnings.map((w) => w.includes('안쪽 원호 반지름(3)이 공구 반지름(4)보다 작거나 같음')), on).toEqual([true]);
    }
  });

  it('거울: 감긴 각의 G51.1, 기울인 프레임의 AMIRROR, Heidenhain 사이클 8 + PLANE도 각 0의 거울과 같다', () => {
    const cut = path(SHAPES['접하는 둥글리기']!);
    same(g('G0 A30.\nG51.1 X0', cut), g('G51.1 X0', cut), 0, 30, 'G51.1');
    const cs = cut.replace(/\bR(\d+)\./g, 'CR=$1');
    same(s('ROT X30\nAMIRROR X0', cs), s('MIRROR X0', cs), 0, 30, 'AMIRROR');
    const h = 'L X-30 Y+0 Z+0 R0 FMAX M3\nL X-20 Y+20 RL F100\nL X+20\nCR X+30 Y+10 R+10 DR-\nL Y-20\nCR X+40 Y-30 R+10 DR+\nL X+60\nL X+80 Y+0 R0';
    const mir = 'CYCL DEF 8.0\nCYCL DEF 8.1 X';
    same(tnc('PLANE SPATIAL SPA+30 SPB+0 SPC+0 STAY', h), tnc('* - 0', h), 0, 30, 'PLANE');
    same(tnc(`PLANE SPATIAL SPA+30 SPB+0 SPC+0 STAY\n${mir}`, h), tnc(mir, h), 0, 30, 'PLANE + 사이클 8');
  });

  /** 이송으로 깎은 이동만: 끝점들(거꾸로 돌려), 길이, 시간 */
  const cuts = (p: NcProgram, axis = 0, deg = 0): { ends: number[][]; len: number; time: number } => {
    const m = p.moves;
    const out = { ends: [] as number[][], len: p.stats.feedLength, time: p.stats.feedTime };
    for (let i = 0; i < m.count; i++) if (m.kind[i] === 1 || m.kind[i] === 2) out.ends.push(back(Array.from(m.points.slice(i * 3 + 3, i * 3 + 6)), axis, deg));
    return out;
  };
  const sameCuts = (p: NcProgram, p0: NcProgram, what: string): void => {
    const [a, b] = [cuts(p, 0, 30), cuts(p0)];
    for (const v of b.ends) expect(Math.min(...a.ends.map((q) => Math.hypot(...q.map((x, k) => x - v[k]!)))), `${what} ${v.map((x) => x.toFixed(3)).join()}`).toBeLessThan(1e-6);
    // 원호를 5도 조각으로 그려 길이는 만분의 몇 짧다
    expect(Math.abs(a.len / b.len - 1), what).toBeLessThan(5e-4);
    expect(Math.abs(a.time / b.time - 1), what).toBeLessThan(5e-4);
    const said = (q: NcProgram): string[] => q.warnings.filter((w) => !w.includes('PLANE') && !w.includes('직선 조각으로 그림')).map((w) => w.replace(/^\d+번 줄: /, ''));
    expect(said(p), what).toEqual(said(p0));
  };

  it('모서리 다듬기(,R ,C RND CHR CHF)도 감긴 각·기운 평면에서 각 0과 같은 접점·길이·시간(전에는 빠지거나 마지막 조각하고만 다듬었다)', () => {
    const line = 'G0 X0 Y0 Z0\nG1 X20. Y0 F100 ,R3.\nG1 X20. Y20. ,C2.\nG1 X40. Y20.';
    const arc = 'G0 X0 Y0 Z0\nG1 X20. Y0 F100 ,R3.\nG3 X20. Y30. R40. ,R2.\nG1 X50. ,C2.\nG2 X60. Y0 R30.';
    for (const b of [line, arc]) {
      sameCuts(g('G0 A30.', b), g('', b), `A30 ${b}`);
      sameCuts(g('G68.2 X0 Y0 Z0 I0 J30. K0', b), g('', b), `G68.2 ${b}`);
    }
    const sie = 'G0 X0 Y0 Z0\nG1 X20 Y0 F100 RND=3\nG3 X20 Y30 CR=40 CHR=2\nG1 X50 CHF=2\nG1 Y60 RNDM=2\nX80\nY80\nRNDM=0';
    sameCuts(s('G0 A30', sie), s('', sie), 'Siemens A30');
    sameCuts(s('ROT X30', sie), s('', sie), 'ROT X30');
    const h = 'L X+0 Y+0 Z+0 R0 FMAX M3\nL X+20 F100\nRND R3\nCR X+20 Y+30 R+40 DR+\nRND R2\nL X+50\nCHF 2\nL Y+60';
    sameCuts(tnc('PLANE SPATIAL SPA+30 SPB+0 SPC+0 STAY', h), tnc('* - 0', h), 'PLANE');
  });

  it('다듬지 못하는 모서리의 까닭도 각 0과 같고, 각이 바뀌는 이동과 만나는 모서리만 따로 알린다', () => {
    const b = 'G0 X0 Y0 Z0\nG1 X20. Y0 F100 ,R3.\nG0 X30. Y10.\nG1 X40. ,C3.\nG1 Z5.\nG1 X60. ,R50.\nG1 Y40.\nG1 X50. ,R1.\nG1 X80.';
    expect(g('', b).warnings).toHaveLength(4);
    for (const on of ['G0 A30.', 'G68.2 X0 Y0 Z0 I0 J30. K0']) sameCuts(g(on, b), g('', b), on);
    expect(g('G0 A30.', 'G0 X0 Y0 Z0\nG1 X20. F100 ,R3.\nG1 Y20. A40.').warnings.some((w) => w.includes(',R: 회전축을 감는 동안의 모서리는 그대로 그림'))).toBe(true);
  });

  it('보정을 켠 모서리 다듬기, 접선 원호(CT), G93 시간도 같다', () => {
    const b = path('G41 D1 G1 X20. Y0\nG3 X20. Y40. R20. ,R5.\nG1 X0 Y60. ,C3.\nG1 Y80.\nG40 G1 X-30.');
    same(g('G0 A30.', b), g('', b), 0, 30, 'A30');
    same(g('G68.2 X0 Y0 Z0 I0 J30. K0', b), g('', b), 0, 30, 'G68.2');
    const ct = 'G0 X0 Y0 Z0\nG1 X20 Y0 F100\nCT X30 Y10\nCT X50 Y10\nG1 X60 Y10';
    for (const on of ['G0 A30', 'ROT X30']) sameCuts(s(on, ct), s('', ct), on);
    const g93 = 'G0 X0 Y0 Z0\nG93\nG1 X20. F2. ,R3.\nG3 X30. Y10. R40. F3.\nG1 X60. F2.\nG94';
    for (const on of ['G0 A30.', 'G68.2 X0 Y0 Z0 I0 J30. K0']) sameCuts(g(on, g93), g('', g93), on);
  });

  it('나눈 원호의 표: 조각 수·중심·법선·부호 있는 중심각, 그리는 이동 조각은 그대로', () => {
    const p = g('G0 A90.', 'G0 X-20. Y0\nG1 Z10. F100\nG2 X20. Y0 I20. J0\nG3 X-20. Y0 I-20. J0');
    const t = p.bentArcs!;
    expect([t.count, [...t.moves]]).toEqual([2, [36, 36]]);
    expect(Array.from(t.center, r6)).toEqual([0, -10, 0, 0, -10, 0]);
    expect(Array.from(t.normal, r6)).toEqual([0, -1, 0, 0, -1, 0]);
    expect(Array.from(t.sweep, r6)).toEqual([-3.141593, 3.141593]);
    // 각 0이거나 돌면서 가는 원호는 적지 않는다(원호 그대로거나 호가 아님)
    expect(g('G0 A0', 'G0 X-20. Y0\nG2 X20. Y0 I20. J0 F100').bentArcs).toBeUndefined();
    expect(g('G0 A10.', 'G0 X-20. Y0\nG2 X20. Y0 I20. J0 A50. F100').bentArcs).toBeUndefined();
  });
});

describe('공구보다 작은 안쪽 원호(575차): 답이 놓인 각에 따라 갈리지 않는다', () => {
  // 옮긴 호가 중심 반대쪽으로 뒤집히면 처음 자리에서 딱 ±180도라 반올림이 부호를 갈랐다 — 같은 윤곽이 각에 따라 「원호가 남지 않음」이 되거나 한 바퀴를 더 돌았다
  const deg = (v: number): number => Math.round((v * 180) / Math.PI * 100) / 100 + 0;
  const rot = (x: number, y: number, d: number): [number, number] => {
    const [c, s] = [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)];
    return [x * c - y * s, x * s + y * c];
  };
  type Seg = [g: number, x: number, y: number, cx?: number, cy?: number];
  /** 윤곽을 d도 돌려 적고(중심은 IJ) 보정 경로의 알림과 호의 중심각을 읽는다 */
  const comp = (side: 41 | 42, segs: Seg[], d: number, r = 4, dig = 9): NcCompPath => {
    const f = (v: number): string => v.toFixed(dig);
    let [px, py] = rot(-40, 0, d);
    const out = [`G0 X${f(px)} Y${f(py)}`];
    segs.forEach(([g, x, y, cx, cy], k) => {
      const e = rot(x, y, d);
      let l = `${k ? '' : `G${side} D1 F100 `}G${g} X${f(e[0])} Y${f(e[1])}`;
      if (cx !== undefined) {
        const c = rot(cx, cy!, d);
        l += ` I${f(c[0] - px)} J${f(c[1] - py)}`;
      }
      out.push(l);
      [px, py] = e;
    });
    const e = rot(0, 80, d);
    return ncCompPath(parseGcode(makeSource(`G21 G90 G17\nT1 M6\nS1000 M3\n${out.join('\n')}\nG40 G1 X${f(e[0])} Y${f(e[1])}\nM30`), { toolTable: { 1: { radius: r } } }));
  };
  const said = (c: NcCompPath): string[] => c.warnings.map((w) => w.replace(/^\d+번 줄: /, '')).sort();
  const at = (side: 41 | 42, segs: Seg[], d: number): string => {
    const c = comp(side, segs, d);
    return JSON.stringify([said(c), Array.from(c.sweep).filter(Boolean).map(deg)]);
  };
  const SHAPES: Record<string, [41 | 42, Seg[]]> = {
    접함: [41, [[1, -20, 20], [1, 20, 20], [3, 23, 23, 20, 23], [1, 23, 40]]],
    반원: [41, [[1, -20, 20], [1, 20, 20], [3, 20, 26, 20, 23], [1, -10, 26]]],
    '반지름 = 공구': [41, [[1, -20, 20], [1, 20, 20], [3, 24, 24, 20, 24], [1, 24, 40]]],
    '모난 모서리': [41, [[1, -20, 20], [1, 20, 20], [3, 20, 24, 18.5, 22], [1, 40, 40]]],
    'G2 안쪽': [42, [[1, -20, -20], [1, 20, -20], [2, 23, -23, 20, -23], [1, 23, -40]]],
  };
  it.each(Object.entries(SHAPES))('%s', (_, [side, segs]) => {
    const answers = new Map<string, number[]>();
    for (let d = 0; d < 360; d += 15) {
      const a = at(side, segs, d);
      answers.set(a, [...(answers.get(a) ?? []), d]);
    }
    expect([...answers.values()].map((v) => v.length)).toEqual([24]);
  });
  // 실제 프로그램은 소수 셋째 자리로 적는다. 접한 모서리도 0.001 mm쯤 어긋나, 반지름이 공구와 같은 모서리가 각에 따라 「간섭 가능」이 되었다
  const pocket = (r: number): Seg[] => [[1, 30 - r, 0], [3, 30, r, 30 - r, r], [1, 30, 20 - r], [3, 30 - r, 20, 30 - r, 20 - r], [1, r, 20], [3, 0, 20 - r, r, 20 - r], [1, 0, r], [3, r, 0, r, r], [1, 15, 0]];
  const kinds = (side: 41 | 42, segs: Seg[], dig: number, r = 4): string[] => {
    const all = new Set<string>();
    for (let d = 0.37; d < 360; d += 7) all.add([...new Set(said(comp(side, segs, d, r, dig)).map((w) => w.replace(/\([\d.]+\)/g, '')))].join('|'));
    return [...all];
  };
  const SMALL = '안쪽 원호 반지름이 공구 반지름보다 작거나 같음 — 보정 경로가 뒤집힘';
  it.each([[3, 1], [3, 3], [3, 4], [4, 4], [6, 4]])('소수 %i자리로 적은 주머니(모서리 반지름 %i, 공구 4)는 어느 각에서나 「작거나 같음」만', (dig, r) => {
    expect(kinds(41, pocket(r), dig)).toEqual([SMALL]);
  });
  it('공구보다 큰 모서리는 소수 셋째 자리로 적어도 어느 각에서나 알림이 없다', () => {
    expect(kinds(41, pocket(5), 3)).toEqual(['']);
  });
  it('짧은 직선을 이은 오목한 곡선과 공구보다 좁은 홈은 셋째 자리로 적어도 늘 간섭으로 알린다', () => {
    const curve: Seg[] = [[1, 0, 0], [1, 20, 0]];
    for (let k = 1; k <= 30; k++) curve.push([1, 20 + 2 * Math.sin((k * Math.PI) / 60), 2 - 2 * Math.cos((k * Math.PI) / 60)]);
    curve.push([1, 22, 30]);
    for (const said of kinds(41, curve, 3)) expect(said).toMatch(/간섭/);
    for (const said of kinds(41, [[1, 0, 0], [1, 20, 0], [1, 20, 2], [1, 0, 2]], 3)) expect(said).toMatch(/간섭/);
  });
});
