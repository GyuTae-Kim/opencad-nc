// Siemens 면 깎기·나사 밀링(358차 — 리드가 정한 주제: CYCLE71 먼저, 시간이 남으면 CYCLE90).
// CYCLE71(면 깎기)은 44차부터 그린다(siemens-cycle71.test) — 이 파일은 그것이 그대로인지만 한 번 본다.
// CYCLE90(나사 밀링)은 그 전까지 「Siemens 사이클 CYCLE90은(는) 지원하지 않음(그리지 않음)」 경고만 했다. 근거: SINUMERIK 840D/840Di/810D 프로그래밍 설명서
// 사이클(04.00판) 3.3절 3-107~3-112쪽 — 매개변수 차례(RTP, RFP, SDIS, DP, DPR, DIATH, KDIAM, PIT, FFR, CDIR, TYPTH, CPA, CPO), 밖 나사 순서(3-108 —
// 반대 회전 원으로 들어가 나선, 시작 자리 G2 = 1사분면·G3 = 4사분면), 안 나사 순서(3-109 — 중심에서 G1로 접근 원, 같은 회전 원으로 들어가고 나와 중심으로 G0),
// 나사 축 넘침 Δz = PIT/4 · (2·WR + RDIFF)/DIATH(3-110), CDIR이 틀리면 G3(3-111), 예(3-112)와 알람 61000·61105.
// 들어가기·나오기 원의 크기(반지름 RDIFF/2 사분원)·공구 중심 원(안 DIATH/2 − WR, 밖 KDIAM/2 + WR)·밖 나사의 Δz 자리까지 G1은 정한 것(README 358차)
import { describe, expect, it } from 'vitest';
import { FLAG_CYCLE, MOVE_ARC, MOVE_RAPID, moveEnd, type NcProgram } from '../src/model';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';
import { languages, translate } from '../site/i18n.mjs';

type Tools = Record<number, { diameter?: number; radius?: number }>;
const R5: Tools = { 1: { radius: 5 } };
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const run = (text: string, toolTable: Tools | undefined = R5, maxMoves?: number): NcProgram => parseSiemens(makeSource(text), { initialPosition: [0, 0, 50], toolTable, maxMoves });
const warns = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''));
const cyc = (p: NcProgram): number[] => {
  const out: number[] = [];
  for (let i = 0; i < p.moves.count; i++) if (p.moves.flags[i]! & FLAG_CYCLE) out.push(i);
  return out;
};
const end = (p: NcProgram, i: number): number[] => moveEnd(p.moves, i).map(r3);
/** 사이클 이동: 직선은 [G0·G1, 끝 X, Y, Z], 원호는 ['A', 끝 X, Y, Z, 중심 X, Y, 회전 각(도 — 반시계 +)] */
const path = (p: NcProgram): (string | number)[][] =>
  cyc(p).map((i) => {
    if (p.moves.kind[i] !== MOVE_ARC) return [p.moves.kind[i] === MOVE_RAPID ? 'G0' : 'G1', ...end(p, i)];
    const a = p.moves.arc[i]!;
    return ['A', ...end(p, i), r3(p.arcs.center[a * 3]!), r3(p.arcs.center[a * 3 + 1]!), Math.round((p.arcs.sweep[a]! * 180) / Math.PI)];
  });
const head = (more = ''): string => `G71 G17 G90 G94 T1 D1 S1000 M3${more}\nG0 X0 Y0 Z20\n`;
const D = Math.PI / 180;
/** 나선 조각: 중심 (cx, cy)·반지름 r, 0도에서 모두 sw도(반시계 +)를 n 조각(반 바퀴 이하)으로, 높이 z0 → z1 */
const helix = (cx: number, cy: number, r: number, sw: number, n: number, z0: number, z1: number): (string | number)[][] => {
  const out: (string | number)[][] = [];
  for (let k = 1; k <= n; k++) {
    const a = ((sw * k) / n) * D;
    out.push(['A', r3(cx + r * Math.cos(a)), r3(cy + r * Math.sin(a)), r3(z0 + ((z1 - z0) * k) / n), cx, cy, Math.round(sw / n)]);
  }
  return out;
};
/** 중심 (cx, cy)에서 각 t(도) 쪽으로 반지름 방향 rad, 그와 수직(반시계 쪽) tan만큼 간 자리 */
const polar = (cx: number, cy: number, rad: number, tan: number, t: number): number[] => {
  const c = Math.cos(t * D);
  const s = Math.sin(t * D);
  return [r3(cx + rad * c - tan * s), r3(cy + rad * s + tan * c)];
};
/** Δz = PIT/4 · (2·WR + RDIFF)/DIATH(3-110) */
const overshoot = (pit: number, wr: number, rdiff: number, diath: number): number => ((pit / 4) * (2 * wr + rdiff)) / diath;

describe('CYCLE71 면 깎기(44차부터 — 358차는 했음)', () => {
  it('_VARI 31(긴 축 오가며 거친 깎기)을 경고 없이 그린다', () => {
    const p = run(`${head()}CYCLE71(10, 0, 2, -1, 0, 0, 60, 40, 0, 1, 8, 5, 0, 500, 31, 2)\nM30`);
    expect(warns(p)).toEqual([]);
    expect(cyc(p).length).toBeGreaterThan(10);
  });
});

describe('CYCLE90 나사 밀링(358차)', () => {
  it('설명서 예(3-112) 안 나사: X60 Y50, M60 × 2 깊이 40(DPR), G2 — 중심에서 G1로 접근 원 → 사분원으로 나사에 → 나선 20바퀴 → 사분원으로 나옴 → 중심 → 후퇴 면', () => {
    const p = run('N10 G90 G0 G17 X0 Y0 Z80 S200 M3\nN20 T5 D1\nN30 CYCLE90(48, 40, 5, , 40, 60, 50, 2, 500, 2, 0, 60, 50)\nN40 G0 G90 Z100\nN50 M02', { 5: { radius: 4 } });
    // 설명서 예 그대로(G71 없음) — 단위 알림만
    expect(warns(p)).toEqual(['단위 코드(G70/G71)가 없어 mm로 봄']);
    // 공구 중심 원 = 30 − 4 = 26, RDIFF = 26 → 들어가기·나오기 사분원 반지름 13, Δz = 2/4 · (8 + 26)/60
    const dz = r3(overshoot(2, 4, 26, 60));
    expect(dz).toBe(0.283);
    expect(path(p)).toEqual([
      ['G0', 0, 0, 48],
      ['G0', 60, 50, 48],
      ['G0', 60, 50, 45],
      ['G1', 73, 63, 40.283],
      ['A', 86, 50, 40, 73, 50, -90],
      ...helix(60, 50, 26, -7200, 40, 40, 0),
      ['A', 73, 37, -0.283, 73, 50, -90],
      ['G0', 60, 50, -0.283],
      ['G0', 60, 50, 48],
    ]);
    // 나선·들어가기·나오기는 FFR
    const c = cyc(p);
    expect(p.moves.feed[c[3]!]).toBe(500);
    expect(p.moves.feed[c[4]!]).toBe(500);
    expect(p.moves.feed[c[10]!]).toBe(500);
    // 사이클 뒤 G0 Z100(앞 모드 그대로)
    expect(end(p, p.moves.count - 1)).toEqual([60, 50, 100]);
  });

  it('밖 나사 G3: 시작 자리는 4사분면, 반대 회전(G2) 사분원으로 들어가 나선 4바퀴, 반대 회전으로 나와 후퇴 면 — 안전 거리에서 Δz 자리까지는 G1', () => {
    const p = run(`${head()}CYCLE90(10, 0, 2, -6, , 20, 17, 1.5, 300, 3, 1, 0, 0)\nM30`);
    expect(warns(p)).toEqual([]);
    // 공구 중심 원 = 8.5 + 5 = 13.5, RDIFF = 10 + 5 = 15 → 사분원 반지름 7.5(중심 21), Δz = 1.5/4 · 25/20
    const dz = overshoot(1.5, 5, 15, 20);
    expect(path(p)).toEqual([
      ['G0', 0, 0, 10],
      ['G0', 21, -7.5, 10],
      ['G0', 21, -7.5, 2],
      ['G1', 21, -7.5, r3(dz)],
      ['A', 13.5, 0, 0, 21, 0, -90],
      ...helix(0, 0, 13.5, 1440, 8, 0, -6),
      ['A', 21, 7.5, r3(-6 - dz), 21, 0, -90],
      ['G0', 21, 7.5, 10],
    ]);
  });

  it('바퀴 수가 반 바퀴의 정수배가 아니면 같은 조각으로 나누고, 나오기 사분원은 나선이 끝난 각에서', () => {
    const p = run(`${head()}CYCLE90(10, 0, 2, -5, , 20, 17, 1.5, 300, 3, 0, 0, 0)\nM30`);
    expect(warns(p)).toEqual([]);
    // 안 나사: 공구 중심 원 10 − 5 = 5, 사분원 2.5, 5 / 1.5 바퀴 = 1200도를 7 조각, 끝 각 120도
    const m = path(p);
    const arcs = m.filter((x) => x[0] === 'A');
    expect(arcs.slice(1, -1)).toEqual(helix(0, 0, 5, 1200, 7, 0, -5));
    const dz = overshoot(1.5, 5, 5, 20);
    expect(arcs.at(-1)).toEqual(['A', ...polar(0, 0, 2.5, 2.5, 120), r3(-5 - dz), ...polar(0, 0, 2.5, 0, 120), 90]);
    expect(m.slice(-2)).toEqual([
      ['G0', 0, 0, r3(-5 - dz)],
      ['G0', 0, 0, 10],
    ]);
  });

  it('가공 방향 CDIR: 2 = G2(시작 자리 1사분면)·3 = G3(4사분면), 안 나사 들어가기는 같은 회전·밖 나사는 반대 회전, 틀린 값은 알리고 G3', () => {
    /** [시작 자리 Y 부호, 들어가기 원 회전 부호, 나선 회전 부호] */
    const one = (typth: number, cdir: number): number[] => {
      const m = path(run(`${head()}CYCLE90(10, 0, 2, -4, , 20, 17, 2, 300, ${cdir}, ${typth}, 0, 0)\nM30`));
      const i = m.findIndex((x) => x[0] === 'A');
      return [Math.sign(m[i - 1]![2] as number), Math.sign(m[i]![6] as number), Math.sign(m[i + 1]![6] as number)];
    };
    expect(one(0, 2)).toEqual([1, -1, -1]);
    expect(one(0, 3)).toEqual([-1, 1, 1]);
    expect(one(1, 2)).toEqual([1, 1, -1]);
    expect(one(1, 3)).toEqual([-1, -1, 1]);
    expect(one(1, 7)).toEqual(one(1, 3));
    expect(warns(run(`${head()}CYCLE90(10, 0, 2, -4, , 20, 17, 2, 300, 7, 1, 0, 0)\nM30`))).toEqual(['CYCLE90: 가공 방향(CDIR = 7)이 2·3이 아니어서 G3으로 그림']);
  });

  it('아래에서 위로(3-109 — 후퇴 면이 나사 아래): 기준면 −20에서 깊이 0까지 올라가며, 들어가기는 기준면 아래 Δz에서·나오기는 깊이 위 Δz까지', () => {
    const p = run(`${head()}CYCLE90(-30, -20, 2, 0, , 20, 17, 2, 300, 2, 0, 40, 0)\nM30`);
    expect(warns(p)).toEqual([]);
    const dz = overshoot(2, 5, 5, 20);
    expect(path(p)).toEqual([
      ['G0', 0, 0, -30],
      ['G0', 40, 0, -30],
      ['G0', 40, 0, -22],
      ['G1', 42.5, 2.5, r3(-20 - dz)],
      ['A', 45, 0, -20, 42.5, 0, -90],
      ...helix(40, 0, 5, -3600, 20, -20, 0),
      ['A', 42.5, -2.5, r3(dz), 42.5, 0, -90],
      ['G0', 40, 0, r3(dz)],
      ['G0', 40, 0, -30],
    ]);
  });

  it('공구 반지름을 모르면 알리고 0으로: 공구 중심 원 = DIATH/2, Δz = PIT/8', () => {
    const p = run(`${head()}CYCLE90(10, 0, 2, -4, , 20, 17, 2, 300, 3, 0, 30, 0)\nM30`, {});
    expect(warns(p)).toEqual(['CYCLE90: 공구 반지름을 몰라 반지름 0으로 그림']);
    expect(path(p)).toEqual([
      ['G0', 0, 0, 10],
      ['G0', 30, 0, 10],
      ['G0', 30, 0, 2],
      ['G1', 35, -5, 0.25],
      ['A', 40, 0, 0, 35, 0, 90],
      ...helix(30, 0, 10, 720, 4, 0, -4),
      ['A', 35, 5, -4.25, 35, 0, 90],
      ['G0', 30, 0, -4.25],
      ['G0', 30, 0, 10],
    ]);
  });

  it('프레임 TRANS를 따른다 — 나선 원호 중심이 옮긴 중심', () => {
    const p = run(`${head()}TRANS X100 Y50\nCYCLE90(10, 0, 2, -2, , 20, 17, 2, 300, 3, 1, 0, 0)\nM30`);
    expect(warns(p)).toEqual([]);
    const centers = path(p)
      .filter((x) => x[0] === 'A')
      .slice(1, -1)
      .map((x) => [x[4], x[5]]);
    expect(centers).toEqual([
      [100, 50],
      [100, 50],
    ]);
  });

  it('그리지 않는 것·알리는 것: 깊이 없음, 알람 61101, 나사 치수, TYPTH, D0(알람 61000), 안 나사 공구가 큼(알람 61105), DP·DPR 다름 — 모두 네 언어로 옮겨짐', () => {
    const W = (call: string, tools: Tools | undefined = R5, more = ''): string[] => warns(run(`${head(more)}${call}\nM30`, tools));
    const cases: [string, string][] = [
      ['CYCLE90(10, 0, 2, , , 20, 17, 2, 300, 2, 0)', 'CYCLE90: 깊이(DP·DPR)가 없음 — 그리지 않음'],
      ['CYCLE90(0, 0, 2, , 5, 20, 17, 2, 300, 2, 0)', 'CYCLE90: 후퇴 면과 기준면이 같은데 상대 깊이(DPR)를 줌(알람 61101) — 그리지 않음'],
      ['CYCLE90(10, 0, 2, -5, , 20, 20, 2, 300, 2, 0)', 'CYCLE90: 나사 치수가 맞지 않음(DIATH = 20, KDIAM = 20, PIT = 2) — 그리지 않음'],
      ['CYCLE90(10, 0, 2, -5, , 20, 17, 0, 300, 2, 0)', 'CYCLE90: 나사 치수가 맞지 않음(DIATH = 20, KDIAM = 17, PIT = 0) — 그리지 않음'],
      ['CYCLE90(10, 0, 2, -5, , 20, 17, 2, 300, 2, 2)', 'CYCLE90: 나사 종류(TYPTH = 2)가 0·1이 아님 — 그리지 않음'],
      ['CYCLE90(10, 0, 2, -5, , 20, 17, 2, 300, 2, 0)', 'CYCLE90: 공구 지름이 나사 안지름(KDIAM)보다 작지 않음(알람 61105) — 그리지 않음'],
    ];
    for (const [call, w] of cases.slice(0, 5)) expect(W(call), call).toEqual([w]);
    expect(W(cases[5]![0], { 1: { radius: 8.5 } })).toEqual([cases[5]![1]]);
    // 밖 나사는 공구 크기를 보지 않는다
    expect(W('CYCLE90(10, 0, 2, -5, , 20, 17, 2, 300, 2, 1)', { 1: { radius: 8.5 } })).toEqual([]);
    const d0 = 'CYCLE90: 공구 보정이 없음(D0 — 알람 61000) — 그리지 않음';
    const p0 = run(`G71 G17 G90 G94 T1 D0 S1000 M3\nG0 X0 Y0 Z20\nCYCLE90(10, 0, 2, -5, , 20, 17, 2, 300, 2, 0)\nM30`);
    expect(warns(p0)).toEqual([d0]);
    expect(cyc(p0)).toEqual([]);
    const differ = 'CYCLE90: DP와 DPR이 달라 DPR 깊이로 그림';
    expect(W('CYCLE90(10, 0, 2, -5, 6, 20, 17, 2, 300, 2, 0)')).toEqual([differ]);
    const all = [
      ...cases.map((c) => c[1]),
      d0,
      differ,
      'CYCLE90: 가공 방향(CDIR = 7)이 2·3이 아니어서 G3으로 그림',
      'CYCLE90: 공구 반지름을 몰라 반지름 0으로 그림',
    ];
    for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko')) for (const w of all) expect(translate(w, code), `${code}: ${w}`).not.toMatch(/[가-힣]/);
  });

  it('「지원하지 않음」 경고가 사라지고, 그 밖의 사이클(CYCLE930 — 359차가 CYCLE93을 그리게 되어 바꿈)은 그대로 경고만', () => {
    const p = run(`${head()}CYCLE90(10, 0, 2, -4, , 20, 17, 2, 300, 3, 1, 0, 0)\nCYCLE930(10, 0, 1, -5)\nM30`);
    expect(warns(p)).toEqual(['Siemens 사이클 CYCLE930은(는) 지원하지 않음(그리지 않음)']);
    // 밖 나사(깊이 4·피치 2): 후퇴 면·시작 자리·안전 거리 G0 셋, Δz 자리 G1, 들어가기, 나선 반 바퀴 넷(2바퀴), 나오기, 후퇴 면
    expect(cyc(p).length).toBe(11);
  });

  it('이동 한도: 아주 작은 PIT는 한도에서 멈추고 한 번 알린 뒤 다음 줄을 읽지 않는다', () => {
    const LIMIT = 500;
    const p = run(`${head()}CYCLE90(10, 0, 2, -10, , 20, 17, 0.001, 300, 3, 1, 0, 0)\nG0 X100\nM30`, R5, LIMIT);
    expect(p.moves.count).toBeLessThanOrEqual(LIMIT);
    expect(p.warnings.filter((w) => w.includes(`이동이 ${LIMIT}개를 넘어 나머지는 읽지 않음`))).toHaveLength(1);
    expect(end(p, p.moves.count - 1)[0]).not.toBe(100);
  });
});
