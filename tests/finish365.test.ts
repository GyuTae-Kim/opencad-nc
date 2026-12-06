/**
 * Heidenhain 다듬질 사이클 212(사각 포켓)·213(사각 보스)·214(원 포켓)·215(원 보스)(365차) — HEIDENHAIN TNC 310 사용 설명서
 * (NC 소프트웨어 286 140-xx, 문서 331 645-22) 8.3절 111~118쪽의 차례대로:
 * 1 공구 축으로 안전 거리(2차 안전 거리가 있으면 그쪽) → 가운데(Q216·Q217) 위 / 2 작업 평면에서 시작점으로 /
 * 3 안전 거리로 내려와 절입 이송(Q206)으로 첫 깊이(Q202씩) / 4 완성 윤곽에 접선으로 들어가 하향으로 한 바퀴 / 5 접선으로 나와 시작점으로 /
 * 6 깊이까지 되풀이 / 7 안전 거리(또는 2차 안전 거리)로 올라 가운데로(끝 자리 = 시작 자리).
 * 정해 그린 것(설명서에 셈이 없음): 시작점 — 포켓은 미리 깎인 벽(212 = Q218/2 − Q221, 214 = Q222/2)에서 공구 반지름 안쪽
 * (0보다 작으면 가운데), 보스는 미리 깎인 벽(213 = Q218/2 + Q221, 214 = Q222/2) 밖 공구 반지름 × 3.5(「약 3.5배」), 모두 주축 + 쪽.
 * 접선 접근·물러남은 시작점과 윤곽 위 닿는 점(주축 + 쪽 가운데)을 지름으로 하는 반원 둘, 층 사이는 시작점에서 바로 다음 깊이로.
 * 모두 직접 만든 작은 합성 프로그램(설명서 124쪽 예의 213 값 포함)
 */
import { describe, expect, it } from 'vitest';
import { parseHeidenhain } from '../src/heidenhain';
import { MOVE_ARC, MOVE_DRILL, MOVE_FEED, MOVE_RAPID, moveEnd, moveStart, type NcProgram } from '../src/model';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const prog = (tool: number, cyc: string, call = '6 CYCL CALL'): NcProgram =>
  parseHeidenhain(`0 BEGIN PGM FIN MM
1 TOOL DEF 1 L+0 R+${tool}
2 TOOL CALL 1 Z S3000 F500
3 L X+0 Y+0 Z+50 R0 FMAX
5 ${cyc}
${call}
7 L Z+50 FMAX
8 END PGM FIN MM
`);
const common = (depth: number, step: number, second: number): string =>
  ` Q200=2 ;SET-UP CLEARANCE ~\n Q201=${depth} ;DEPTH ~\n Q206=150 ;FEED RATE FOR PLUNGING ~\n Q202=${step} ;PLUNGING DEPTH ~\n Q207=500 ;FEED RATE FOR MILLING ~\n Q203=+0 ;SURFACE COORDINATE ~\n Q204=${second} ;2ND SET-UP CLEARANCE`;
const C214 = `CYCL DEF 214 CIRCULAR POCKET FINISHING ~\n${common(-8, 4, 10)} ~\n Q216=+20 ;CENTER IN 1ST AXIS ~\n Q217=+10 ;CENTER IN 2ND AXIS ~\n Q222=40 ;WORKPIECE BLANK DIA. ~\n Q223=50 ;FINISHED PART DIA.`;
const C215 = `CYCL DEF 215 CIRCULAR STUD FINISHING ~\n${common(-8, 4, 10)} ~\n Q216=+20 ;CENTER IN 1ST AXIS ~\n Q217=+10 ;CENTER IN 2ND AXIS ~\n Q222=50 ;WORKPIECE BLANK DIA. ~\n Q223=40 ;FINISHED PART DIA.`;
const C212 = (q220: string): string =>
  `CYCL DEF 212 POCKET FINISHING ~\n${common(-8, 4, 10)} ~\n Q216=+50 ;CENTER IN 1ST AXIS ~\n Q217=+40 ;CENTER IN 2ND AXIS ~\n Q218=60 ;FIRST SIDE LENGTH ~\n Q219=40 ;SECOND SIDE LENGTH ~\n${q220} Q221=2 ;ALLOWANCE 1ST AXIS`;
// 설명서 124쪽 예(TOOL DEF 1 R+6)의 213
const C213 = `CYCL DEF 213 STUD FINISHING ~\n${common(-30, 5, 20)} ~\n Q216=+50 ;CENTER IN 1ST AXIS ~\n Q217=+50 ;CENTER IN 2ND AXIS ~\n Q218=90 ;FIRST SIDE LENGTH ~\n Q219=80 ;SECOND SIDE LENGTH ~\n Q220=0 ;CORNER RADIUS ~\n Q221=5 ;ALLOWANCE 1ST AXIS`;

type Arc = { c: [number, number]; r: number; sweep: number; z: number };
const arcs = (p: NcProgram): Arc[] => {
  const out: Arc[] = [];
  for (let i = 0; i < p.moves.count; i++) {
    if (p.moves.kind[i] !== MOVE_ARC) continue;
    const k = p.moves.arc[i]!;
    const e = moveEnd(p.moves, i);
    const c: [number, number] = [p.arcs.center[k * 3]!, p.arcs.center[k * 3 + 1]!];
    out.push({ c: [r3(c[0]), r3(c[1])], r: r3(Math.hypot(e[0] - c[0], e[1] - c[1])), sweep: r3(p.arcs.sweep[k]!), z: r3(e[2]) });
  }
  return out;
};
/** 깊이 z에서 평면 안을 도는 절삭의 부호 있는 넓이(반시계 +, 원호는 활꼴까지) */
const turn = (p: NcProgram, z: number): number => {
  let a = 0;
  for (let i = 0; i < p.moves.count; i++) {
    if (p.moves.kind[i] === MOVE_RAPID || p.moves.kind[i] === MOVE_DRILL) continue;
    const s = moveStart(p.moves, i);
    const e = moveEnd(p.moves, i);
    if (Math.abs(s[2] - z) > 1e-9 || Math.abs(e[2] - z) > 1e-9) continue;
    a += (s[0] * e[1] - e[0] * s[1]) / 2;
    if (p.moves.kind[i] === MOVE_ARC) {
      const k = p.moves.arc[i]!;
      const sw = p.arcs.sweep[k]!;
      const rr = Math.hypot(e[0] - p.arcs.center[k * 3]!, e[1] - p.arcs.center[k * 3 + 1]!);
      a += ((rr * rr) / 2) * (sw - Math.sin(sw));
    }
  }
  return a;
};
/** 사이클을 부른 블록(첫 원호를 낸 줄)이 낸 이동의 끝점 — 앞 「3 L」·뒤 「7 L」 블록의 이동은 뺌 */
const cycleEnds = (p: NcProgram): [number, number, number][] => {
  const out: [number, number, number][] = [];
  const at = [...Array(p.moves.count).keys()].find((i) => p.moves.kind[i] === MOVE_ARC);
  if (at === undefined) return out;
  for (let i = 0; i < p.moves.count; i++) if (p.moves.line[i] === p.moves.line[at]) out.push(moveEnd(p.moves, i).map(r3) as [number, number, number]);
  return out;
};
const PI = r3(Math.PI);
const TAU = r3(2 * Math.PI);

describe('Heidenhain 다듬질 사이클 212~215(TNC 310 설명서 8.3절)', () => {
  it('214 원 포켓 다듬질: 층마다 미리 깎인 지름 안 시작점 → 접선 반원 → 반시계 한 바퀴 → 접선 반원 → 시작점, 끝은 2차 안전 거리에서 가운데', () => {
    const p = prog(3, C214);
    expect(p.warnings).toEqual([]);
    const a = arcs(p);
    // 공구 중심 길 반지름 50/2 − 3 = 22, 가운데 (20, 10), 하향(M3) = 포켓 반시계
    expect(a.filter((x) => x.r === 22)).toEqual([
      { c: [20, 10], r: 22, sweep: TAU, z: -4 },
      { c: [20, 10], r: 22, sweep: TAU, z: -8 },
    ]);
    // 시작점 주축 + 쪽 40/2 − 3 = 17 → 닿는 점 22: 지름 5의 반원 둘(들어가기·나오기)
    expect(a.filter((x) => x.r !== 22)).toEqual([
      { c: [39.5, 10], r: 2.5, sweep: PI, z: -4 },
      { c: [39.5, 10], r: 2.5, sweep: PI, z: -4 },
      { c: [39.5, 10], r: 2.5, sweep: PI, z: -8 },
      { c: [39.5, 10], r: 2.5, sweep: PI, z: -8 },
    ]);
    const ends = cycleEnds(p);
    // 1 공구 축으로 2차 안전 거리(0 + 10) → 가운데 위 → 2 시작점 위 → 3 안전 거리(2) → 첫 깊이
    expect(ends.slice(0, 5)).toEqual([
      [0, 0, 10],
      [20, 10, 10],
      [37, 10, 10],
      [37, 10, 2],
      [37, 10, -4],
    ]);
    // 7 끝: 2차 안전 거리로 올라 가운데(끝 자리 = 시작 자리)
    expect(ends.slice(-2)).toEqual([
      [37, 10, 10],
      [20, 10, 10],
    ]);
    // 절입은 Q206 이송, 한 바퀴는 Q207
    const plunge = [...Array(p.moves.count).keys()].filter((i) => p.moves.kind[i] === MOVE_FEED && moveStart(p.moves, i)[2] > moveEnd(p.moves, i)[2] + 1e-9);
    expect(plunge.map((i) => r3(moveEnd(p.moves, i)[2]))).toEqual([-4, -8]);
    expect(turn(p, -8)).toBeGreaterThan(0);
  });

  it('214: 미리 깎인 지름 Q222 = 0이면 포켓 가운데로 절입', () => {
    const p = prog(3, C214.replace('Q222=40', 'Q222=0'));
    expect(p.warnings).toEqual([]);
    // 시작점 = 가운데라 평면 이동 없이 곧바로 내려감(길이 0 이동은 그리지 않음)
    expect(cycleEnds(p).slice(1, 4)).toEqual([
      [20, 10, 10],
      [20, 10, 2],
      [20, 10, -4],
    ]);
    expect(arcs(p).filter((x) => x.r !== 22)[0]).toEqual({ c: [31, 10], r: 11, sweep: PI, z: -4 });
  });

  it('215 원 보스 다듬질: 시작점은 미리 깎인 지름 밖 공구 반지름 × 3.5, 보스는 시계 한 바퀴(하향)', () => {
    const p = prog(3, C215);
    expect(p.warnings).toEqual([]);
    const a = arcs(p);
    // 공구 중심 길 40/2 + 3 = 23, 시작 50/2 + 10.5 = 35.5 → 반원 가운데 29.25·반지름 6.25
    expect(a.filter((x) => x.r === 23).map((x) => [x.c, x.sweep, x.z])).toEqual([
      [[20, 10], -TAU, -4],
      [[20, 10], -TAU, -8],
    ]);
    expect(a.filter((x) => x.r !== 23).map((x) => [x.c, x.r, x.z])).toEqual([
      [[49.25, 10], 6.25, -4],
      [[49.25, 10], 6.25, -4],
      [[49.25, 10], 6.25, -8],
      [[49.25, 10], 6.25, -8],
    ]);
    const ends = cycleEnds(p);
    expect(ends.slice(2, 5)).toEqual([
      [55.5, 10, 10],
      [55.5, 10, 2],
      [55.5, 10, -4],
    ]);
    expect(ends.at(-1)).toEqual([20, 10, 10]);
    expect(turn(p, -4)).toBeLessThan(0);
  });

  it('212 사각 포켓 다듬질: 시작점 = 길이/2 − Q221 − 공구 반지름, 둥근 모서리(Q220 − R) 반시계 한 바퀴', () => {
    const p = prog(3, C212(' Q220=5 ;CORNER RADIUS ~\n'));
    expect(p.warnings).toEqual([]);
    // 공구 중심 길: 반너비 27·17, 모서리 2 → 넓이 54 × 34 − (4 − π)·2², 접선 반원 둘(반지름 1) = π
    for (const z of [-4, -8]) expect(r3(turn(p, z))).toBe(r3(54 * 34 - (4 - Math.PI) * 4 + Math.PI));
    const ends = cycleEnds(p);
    expect(ends.slice(1, 4)).toEqual([
      [50, 40, 10],
      [75, 40, 10],
      [75, 40, 2],
    ]);
    expect(ends.at(-1)).toEqual([50, 40, 10]);
    // 설명서 112쪽: Q220을 넣지 않으면 모서리 반지름 = 공구 반지름(공구 중심 길은 날카로운 모서리)
    const q = prog(3, C212(''));
    expect(q.warnings).toEqual([]);
    expect(r3(turn(q, -8))).toBe(r3(54 * 34 + Math.PI));
  });

  it('213 사각 보스 다듬질(설명서 124쪽 예): 5씩 여섯 층, 시작 = 45 + Q221 5 + 6 × 3.5, 시계 한 바퀴(모서리 = 공구 반지름)', () => {
    const p = prog(6, C213);
    expect(p.warnings).toEqual([]);
    const a = arcs(p);
    const half = a.filter((x) => Math.abs(x.sweep) === PI);
    expect(half).toHaveLength(12);
    expect(new Set(half.map((x) => `${x.c} ${x.r}`))).toEqual(new Set(['111,50 10']));
    expect([...new Set(half.map((x) => x.z))]).toEqual([-5, -10, -15, -20, -25, -30]);
    // 넓이: 보스 고리(102 × 92, 모서리 6) 시계 − 반원 둘(반지름 10) 반시계
    for (const z of [-5, -30]) expect(r3(turn(p, z))).toBe(r3(-(102 * 92 - (4 - Math.PI) * 36) + 100 * Math.PI));
    const ends = cycleEnds(p);
    expect(ends.slice(0, 4)).toEqual([
      [0, 0, 20],
      [50, 50, 20],
      [121, 50, 20],
      [121, 50, 2],
    ]);
    expect(ends.at(-1)).toEqual([50, 50, 20]);
  });

  it('M99로 불러도 같은 길, 점 패턴(220)으로는 부르지 않음(예전 그대로 경고)', () => {
    const base = prog(3, C214);
    const m99 = prog(3, C214, '6 L X+0 Y+0 R0 FMAX M99');
    expect(arcs(m99)).toEqual(arcs(base));
    const pat = prog(3, C214, '6 CYCL DEF 220 POLAR PATTERN ~\n Q216=+0 ~\n Q217=+0 ~\n Q244=40 ~\n Q245=0 ~\n Q246=360 ~\n Q247=90 ~\n Q241=4 ~\n Q200=2 ~\n Q203=+0 ~\n Q204=10');
    expect(arcs(pat)).toEqual([]);
    expect(pat.warnings.some((w) => w.includes('CYCL DEF 220: 부를 드릴 사이클이 없음'))).toBe(true);
  });

  it('공구가 포켓보다 크면 그리지 않고 알림(있는 틀), 그리지 않는 다른 사이클(210)은 예전 그대로 경고', () => {
    const big = prog(30, C214);
    expect(arcs(big)).toEqual([]);
    expect(big.warnings.some((w) => w.includes('CYCL DEF 214: 공구 반지름이 포켓보다 큼 — 그리지 않음'))).toBe(true);
    const slot = prog(3, 'CYCL DEF 210 SLOT RECIP. PLNG ~\n Q200=2 ~\n Q201=-8 ~\n Q207=500 ~\n Q202=4 ~\n Q215=0 ~\n Q203=+0 ~\n Q204=10 ~\n Q216=+50 ~\n Q217=+40 ~\n Q218=60 ~\n Q219=10 ~\n Q224=0 ~\n Q338=0');
    expect(slot.warnings.some((w) => w.includes('CYCL DEF 210은(는) 지원하지 않음'))).toBe(true);
    expect(arcs(slot)).toEqual([]);
  });
});
