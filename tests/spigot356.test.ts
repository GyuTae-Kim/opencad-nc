// Siemens CYCLE77(원 기둥 밀링, 356차): SINUMERIK 840D/840Di/810D 프로그래밍 설명서 사이클(04.00판) 3.14절 3-177~3-180쪽.
// 매개변수 차례(_RTP, _RFP, _SDIS, _DP, _DPR, _PRAD = 기둥 지름, _PA, _PO, _MID, _FAL, _FALD, _FFP1, _FFD, _CDIR, _VARI, _AP1 = 블랭크 기둥 지름)와
// 순서(3-178 — 시작 자리에서 층 깊이로 → 반원으로 윤곽에 다가감 → 둘레 한 바퀴 → 반원으로 떠나 시작 자리 → 다음 층)를 설명서 예(3-180)와
// 합성 프로그램으로 본다. 접근 반원의 크기(시작 자리 = 블랭크·여유 둘레 + 공구 반지름 + 안전 거리)는 설명서가 셈 꼴을 적지 않아 정한 것(README 356차).
// CYCLE76(사각 기둥 밀링 — 같은 설명서 3.13절 3-172~3-176쪽, 기준점 _ZSD[2]·긴 축 각 _STA·모서리 _CRAD·블랭크 _AP1·_AP2)도 같은 길로 본다.
// 그 전에는 둘 다 「Siemens 사이클 CYCLE7x은(는) 지원하지 않음(그리지 않음)」 경고만 했다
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
/** 사이클 직선 이송(G1 — 깊이 절입) 끝점의 Z */
const levels = (p: NcProgram): number[] => path(p).filter((m) => m[0] === 'G1').map((m) => m[3] as number);
/** 사이클 원호의 회전 각(도) */
const sweeps = (p: NcProgram): number[] => path(p).filter((m) => m[0] === 'A').map((m) => m[6] as number);
const head = (more = ''): string => `G71 G17 G90 G94 T1 D1 S1000 M3${more}\nG0 X0 Y0 Z20\n`;
/** 한 층(시작 자리 sx에서 깊이 z로 → 반원 → 둘레 두 반원 → 반원으로 시작 자리), 중심 (cx, cy)·공구 중심 원 반지름 rc·회전 s(둘레 각 부호) */
const layer = (cx: number, cy: number, rc: number, sx: number, z: number, s: number): (string | number)[][] => {
  const mid = r3(cx + (rc + sx) / 2);
  return [
    ['G1', r3(cx + sx), cy, z],
    ['A', r3(cx + rc), cy, z, mid, cy, -s * 180],
    ['A', r3(cx - rc), cy, z, cx, cy, s * 180],
    ['A', r3(cx + rc), cy, z, cx, cy, s * 180],
    ['A', r3(cx + sx), cy, z, mid, cy, -s * 180],
  ];
};

describe('CYCLE77 원 기둥 밀링(356차)', () => {
  it('설명서 예(3-180) 거친 깎기: 지름 50 기둥을 블랭크 55에서, 23 mm를 절입 10 이하 세 층, 상향(M3 → G2), 층마다 반원 접근·한 바퀴·반원 물러남', () => {
    const p = run(`${head()}N20 CYCLE77(10, 0, 3, -20, , 50, 60, 70, 10, 0.5, 0, 900, 800, 1, 1, 55)\nN30 G0 X0 Y0\nM30`);
    expect(warns(p)).toEqual([]);
    // 공구 중심 원 = 25 + _FAL 0.5 + 공구 반지름 5 = 30.5, 시작 자리 = 블랭크 반지름 27.5 + 공구 반지름 5 + 안전 거리 3 = 35.5(가로축 0도 쪽)
    expect(path(p)).toEqual([
      ['G0', 0, 0, 10],
      ['G0', 95.5, 70, 10],
      ['G0', 95.5, 70, 3],
      ...layer(60, 70, 30.5, 35.5, -4.667, -1),
      ...layer(60, 70, 30.5, 35.5, -12.333, -1),
      ...layer(60, 70, 30.5, 35.5, -20, -1),
      ['G0', 95.5, 70, 10],
    ]);
    // 깊이 절입은 _FFD, 평면 길은 _FFP1
    const c = cyc(p);
    expect(p.moves.feed[c[3]!]).toBe(800);
    expect(p.moves.feed[c[4]!]).toBe(900);
    expect(p.moves.feed[c[5]!]).toBe(900);
    // 사이클 뒤 G0 X0 Y0(앞 모드 그대로)
    expect(end(p, p.moves.count - 1)).toEqual([0, 0, 10]);
    expect(p.moves.kind[p.moves.count - 1]).toBe(MOVE_RAPID);
  });

  it('설명서 예(3-180) 다듬질(_VARI 2): 여유 0으로 같은 층·같은 접근 — 공구 중심 원 25 + 5 = 30', () => {
    const p = run(`${head()}N50 CYCLE77(10, 0, 3, -20, , 50, 60, 70, 10, 0, 0, 800, 800, 1, 2, 55)\nM30`);
    expect(warns(p)).toEqual([]);
    expect(path(p)).toEqual([
      ['G0', 0, 0, 10],
      ['G0', 95.5, 70, 10],
      ['G0', 95.5, 70, 3],
      ...layer(60, 70, 30, 35.5, -4.667, -1),
      ...layer(60, 70, 30, 35.5, -12.333, -1),
      ...layer(60, 70, 30, 35.5, -20, -1),
      ['G0', 95.5, 70, 10],
    ]);
  });

  it('가공 방향 _CDIR(3-179 표): 하향 M3 → G3·M4 → G2, 상향 M3 → G2·M4 → G3, 2 = G2, 3 = G3 — 접근·물러남 반원은 그 반대 회전', () => {
    const one = (spindle: string, cdir: number): number[] => sweeps(run(`G71 G17 G90 T1 D1 S1000 ${spindle}\nG0 X0 Y0 Z20\nCYCLE77(10, 0, 2, -5, , 20, 0, 0, 0, 0, 0, 500, 100, ${cdir}, 1)\nM30`));
    const g3 = [-180, 180, 180, -180];
    const g2 = [180, -180, -180, 180];
    expect(one('M3', 0)).toEqual(g3);
    expect(one('M4', 0)).toEqual(g2);
    expect(one('M3', 1)).toEqual(g2);
    expect(one('M4', 1)).toEqual(g3);
    expect(one('M3', 2)).toEqual(g2);
    expect(one('M4', 3)).toEqual(g3);
  });

  it('깊이: 상대 깊이 _DPR(CYCLE81 뜻)·_MID 0이면 한 층, _FALD는 거친 깎기 바닥 여유, _ZSD[1] = 1이면 기준면부터 절입', () => {
    const call = (dp: string, dpr: string, mid: number, fal: number, fald: number): string => `CYCLE77(10, 0, 2, ${dp}, ${dpr}, 20, 0, 0, ${mid}, ${fal}, ${fald}, 500, 100, 2, 1)`;
    expect(levels(run(head() + call('', '6', 0, 0, 0)))).toEqual([-6]);
    expect(levels(run(head() + call('-8', '', 4, 0, 0)))).toEqual([-1.333, -4.667, -8]);
    expect(levels(run(`${head()}_ZSD[1]=1\n${call('-8', '', 4, 0, 0)}`))).toEqual([-4, -8]);
    // 바닥 여유 1이면 -7까지(9 mm를 세 층), 둘레 여유 0.5면 공구 중심 원 10 + 0.5 + 5 = 15.5
    const p = run(head() + call('-8', '', 4, 0.5, 1));
    expect(levels(p)).toEqual([-1, -4, -7]);
    expect(path(p).filter((m) => m[0] === 'A' && m[4] === 0).map((m) => m[1])).toEqual([-15.5, 15.5, -15.5, 15.5, -15.5, 15.5]);
  });

  it('프레임: TRANS·AROT를 따른다 — 시작 자리(가로축 0도 쪽)도 함께 돈다', () => {
    const p = run(`${head()}TRANS X100 Y50\nAROT RPL=90\nCYCLE77(10, 0, 2, -5, , 20, 0, 0, 0, 0, 0, 500, 100, 2, 1)\nM30`);
    expect(warns(p)).toEqual([]);
    // 블랭크가 없으면 시작 자리 = 기둥 10 + 공구 반지름 5 + 안전 거리 2 = 17 → 90도 돌려 (100, 67)
    const m = path(p);
    expect(m[1]).toEqual(['G0', 100, 67, 10]);
    expect(m.filter((x) => x[0] === 'A').map((x) => [x[4], x[5]])).toEqual([
      [100, 66],
      [100, 50],
      [100, 50],
      [100, 66],
    ]);
  });

  it('그리지 않는 것·알리는 것: 지름·깊이 없음, _VARI가 1·2가 아님, 알람 61101, DP·DPR 다름, 공구 반지름 모름, 가공 방향 틀림 — 모두 네 언어로 옮겨짐', () => {
    const W = (call: string, tools: Tools | undefined = R5): string[] => warns(run(`${head()}${call}\nM30`, tools));
    const noDia = run(`${head()}CYCLE77(10, 0, 2, -5)\nM30`);
    expect(warns(noDia)).toEqual(['CYCLE77: 기둥 지름(_PRAD)이 없음 — 그리지 않음']);
    expect(cyc(noDia)).toEqual([]);
    expect(W('CYCLE77(10, 0, 2, , , 20)')).toEqual(['CYCLE77: 깊이(DP·DPR)가 없음 — 그리지 않음']);
    expect(W('CYCLE77(10, 0, 2, -5, , 20, 0, 0, 0, 0, 0, 500, 100, 2, 3)')).toEqual(['CYCLE77: 가공 종류(_VARI = 3)가 맞지 않음 — 그리지 않음']);
    expect(W('CYCLE77(10, 0, 2, -5, , 20, 0, 0, 0, 0, 0, 500, 100, 2)')).toEqual(['CYCLE77: 가공 종류(_VARI = 0)가 맞지 않음 — 그리지 않음']);
    expect(W('CYCLE77(0, 0, 2, , 5, 20, 0, 0, 0, 0, 0, 500, 100, 2, 1)')).toEqual(['CYCLE77: 후퇴 면과 기준면이 같은데 상대 깊이(DPR)를 줌(알람 61101) — 그리지 않음']);
    expect(W('CYCLE77(10, 0, 2, -5, 6, 20, 0, 0, 0, 0, 0, 500, 100, 2, 1)')).toEqual(['CYCLE77: DP와 DPR이 달라 DPR 깊이로 그림']);
    expect(W('CYCLE77(10, 0, 2, -5, , 20, 0, 0, 0, 0, 0, 500, 100, 7, 1)')).toEqual(['CYCLE77: 가공 방향(_CDIR = 7)이 맞지 않아 하향으로 그림']);
    // 공구 반지름을 모르면 0으로: 공구 중심 원 = 기둥 반지름 10, 시작 자리 = 10 + 안전 거리 2
    const blind = run(`${head()}CYCLE77(10, 0, 2, -5, , 20, 0, 0, 0, 0, 0, 500, 100, 2, 1)\nM30`, {});
    expect(warns(blind)).toEqual(['CYCLE77: 공구 반지름을 몰라 반지름 0으로 그림']);
    expect(path(blind).slice(3, 8)).toEqual(layer(0, 0, 10, 12, -5, -1));
    const all = [
      ...warns(noDia),
      'CYCLE77: 깊이(DP·DPR)가 없음 — 그리지 않음',
      'CYCLE77: 가공 종류(_VARI = 3)가 맞지 않음 — 그리지 않음',
      'CYCLE77: 후퇴 면과 기준면이 같은데 상대 깊이(DPR)를 줌(알람 61101) — 그리지 않음',
      'CYCLE77: DP와 DPR이 달라 DPR 깊이로 그림',
      'CYCLE77: 가공 방향(_CDIR = 7)이 맞지 않아 하향으로 그림',
      ...warns(blind),
    ];
    for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko')) for (const w of all) expect(translate(w, code), `${code}: ${w}`).not.toMatch(/[가-힣]/);
  });

  it('「지원하지 않음」 경고가 사라지고, 그 밖의 사이클(CYCLE930 ShopTurn 홈 — 358차가 CYCLE90을, 359차가 CYCLE93을 그리게 되어 바꿈)은 그대로 경고만', () => {
    const p = run(`${head()}CYCLE77(10, 0, 2, -5, , 20, 0, 0, 0, 0, 0, 500, 100, 2, 1)\nCYCLE930(10, 0, 1, -5)\nM30`);
    expect(warns(p)).toEqual(['Siemens 사이클 CYCLE930은(는) 지원하지 않음(그리지 않음)']);
    expect(cyc(p).length).toBe(9);
  });

  it('이동 한도: 아주 작은 _MID는 한도에서 멈추고 한 번 알린 뒤 다음 줄을 읽지 않는다', () => {
    const LIMIT = 500;
    const p = run(`${head()}CYCLE77(10, 0, 2, -10, , 20, 0, 0, 0.0001, 0, 0, 500, 100, 2, 1)\nG0 X100\nM30`, R5, LIMIT);
    expect(p.moves.count).toBeLessThanOrEqual(LIMIT);
    expect(p.warnings.filter((w) => w.includes(`이동이 ${LIMIT}개를 넘어 나머지는 읽지 않음`))).toHaveLength(1);
    expect(end(p, p.moves.count - 1)[0]).not.toBe(100);
  });
});

describe('CYCLE76 사각 기둥 밀링(356차)', () => {
  /** 사각 한 층: 기둥 지역 좌표 → 프로그램 좌표 Q, 공구 중심 반길이 ex·반너비 ey·모서리 er, 시작 자리 sx, 둘레 회전 s(반시계 1) */
  const rect = (Q: (u: number, v: number) => number[], ex: number, ey: number, er: number, sx: number, z: number, s: number): (string | number)[][] => {
    const h = (ex + sx) / 2;
    const q = 90 * s;
    return [
      ['G1', ...Q(sx, 0), z],
      ['A', ...Q(ex, 0), z, ...Q(h, 0), -s * 180],
      ['G1', ...Q(ex, s * (ey - er)), z],
      ['A', ...Q(ex - er, s * ey), z, ...Q(ex - er, s * (ey - er)), q],
      ['G1', ...Q(-ex + er, s * ey), z],
      ['A', ...Q(-ex, s * (ey - er)), z, ...Q(-ex + er, s * (ey - er)), q],
      ['G1', ...Q(-ex, -s * (ey - er)), z],
      ['A', ...Q(-ex + er, -s * ey), z, ...Q(-ex + er, -s * (ey - er)), q],
      ['G1', ...Q(ex - er, -s * ey), z],
      ['A', ...Q(ex, -s * (ey - er)), z, ...Q(ex - er, -s * (ey - er)), q],
      ['G1', ...Q(ex, 0), z],
      ['A', ...Q(sx, 0), z, ...Q(h, 0), -s * 180],
    ];
  };

  it('설명서 예(3-176): 모서리 P1(80, 60) 기준(_ZSD[2] = 1) 60 × 40·모서리 15·10도, 블랭크 80 × 50, 절입 11 이하 두 층, 하향(M3 → G3)', () => {
    const p = run(`G71 G17 G90 G94 T1 D1 S3000 M3\nG0 X100 Y100 Z20\n_ZSD[2]=1\nCYCLE76(10, 0, 2, -17.5, , -60, -40, 15, 80, 60, 10, 11, , , 900, 800, 0, 1, 80, 50)\nM30`);
    expect(warns(p)).toEqual([]);
    // 중심 = 모서리 + 부호 있는 반길이·반너비(모서리 둘레로 10도 돈 축을 따라) — POCKET3과 같은 셈
    const ca = Math.cos((10 * Math.PI) / 180);
    const sa = Math.sin((10 * Math.PI) / 180);
    const c0 = 80 - 30 * ca + 20 * sa;
    const c1 = 60 - 30 * sa - 20 * ca;
    const Q = (u: number, v: number): number[] => [r3(c0 + u * ca - v * sa), r3(c1 + u * sa + v * ca)];
    // 공구 중심: 반길이 30 + 5 = 35, 반너비 20 + 5 = 25, 모서리 15 + 5 = 20, 시작 자리 = 블랭크 반길이 40 + 5 + 안전 거리 2 = 47
    expect(path(p)).toEqual([
      ['G0', 100, 100, 10],
      ['G0', ...Q(47, 0), 10],
      ['G0', ...Q(47, 0), 2],
      ...rect(Q, 35, 25, 20, 47, -7.75, 1),
      ...rect(Q, 35, 25, 20, 47, -17.5, 1),
      ['G0', ...Q(47, 0), 10],
    ]);
  });

  it('중심 기준·G2·다듬질(_VARI 2): 여유 0 — 공구 중심 25 × 15·모서리 5, 시작 자리 = 20 + _FAL 1 + 5 + 2 = 28', () => {
    const p = run(`${head()}CYCLE76(10, 0, 2, -5, , 40, 20, 0, 0, 0, 0, 0, 1, 0, 500, 100, 2, 2)\nM30`);
    expect(warns(p)).toEqual([]);
    const Q = (u: number, v: number): number[] => [u, v];
    expect(path(p)).toEqual([['G0', 0, 0, 10], ['G0', 28, 0, 10], ['G0', 28, 0, 2], ...rect(Q, 25, 15, 5, 28, -5, -1), ['G0', 28, 0, 10]]);
  });

  it('길이·너비 없음은 그리지 않고 알림 — 네 언어로 옮겨짐', () => {
    const p = run(`${head()}CYCLE76(10, 0, 1, -5)\nM30`);
    const w = 'CYCLE76: 길이·너비(_LENG·_WID)가 없음 — 그리지 않음';
    expect(warns(p)).toEqual([w]);
    expect(cyc(p)).toEqual([]);
    for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko')) expect(translate(w, code), code).not.toMatch(/[가-힣]/);
  });
});
