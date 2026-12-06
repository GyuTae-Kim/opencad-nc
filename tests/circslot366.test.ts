/**
 * Heidenhain 원호 홈 사이클 254(CIRCULAR SLOT)(366차) — HEIDENHAIN iTNC 530 사이클 프로그래밍 설명서(SW 60642x-04 SP8, 문서 670388-25)
 * 5.5절 155~160쪽대로:
 * 155쪽 차례 — 홈 가운데 선에서 첫 깊이로 내려가 안에서 밖으로 거친 깎기(다듬질 여유 Q368 남김), 깊이까지 되풀이, 여유가 있으면 홈 벽 다듬질 /
 * 156쪽 — 깊이 0이면 하지 않음, 홈 너비가 공구 지름 두 배보다 크면 안에서 밖으로 여러 바퀴, 끝나면 작업 평면에서 피치 원 가운데로
 * (Q367 ≠ 0이면 공구 축으로 2차 안전 거리만), 대칭이어도 가공 방향은 사이클 그대로 /
 * 158·159쪽 매개변수 — Q219 홈 너비·Q375 피치 원 지름·Q367 홈 자리 기준(0 = Q216·Q217 가운데와 시작 각, 1 = 공구 자리가 왼쪽 끝 원 가운데,
 * 2 = 가운데 선 가운데, 3 = 오른쪽 끝 원 가운데 — 시작 각 Q376은 그 자리 기준)·Q376 시작 각(절대)·Q248 각 길이(증분)·
 * Q378 돌림 각(홈 전체를 피치 원 가운데 둘레로)·Q377 횟수·Q351 하향(+1)·상향(−1).
 * 정해 그린 것(설명서에 셈이 없음 — 253 홈 길과 같은 꼴): 절입은 시작 끝 원 가운데에서 곧게(Q366 왕복·나선은 그리지 않음), 층마다 가운데 선을 따라
 * 끝 원까지 간 뒤 반너비 고리(끝 반원 · 안 호 · 시작 반원 · 바깥 호), 다음 층은 가운데 선으로 시작 끝에 돌아와 절입; Q367 = 1·2·3의 공구 자리는
 * 피치 원 위 각 Q376의 점(1 = 시작 끝, 2 = 가운데, 3 = 끝 끝); 여러 홈(Q377) 사이는 2차 안전 거리로 올라 옮김; 바닥 여유 Q369는 그리지 않음.
 * 모두 직접 만든 작은 합성 프로그램
 */
import { describe, expect, it } from 'vitest';
import { parseHeidenhain } from '../src/heidenhain';
import { MOVE_ARC, moveEnd, type NcProgram } from '../src/model';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const prog = (tool: number, cyc: string, call = '6 CYCL CALL', at = 'X+0 Y+0'): NcProgram =>
  parseHeidenhain(`0 BEGIN PGM SLOT MM
1 TOOL DEF 1 L+0 R+${tool}
2 TOOL CALL 1 Z S3000 F500
3 L ${at} Z+50 R0 FMAX
5 ${cyc}
${call}
7 L Z+50 FMAX
8 END PGM SLOT MM
`);
type Opt = { width?: number; allow?: number; pos?: number; start?: number; len?: number; step?: number; count?: number; climb?: number; op?: number; dia?: number };
const C254 = (o: Opt = {}): string =>
  `CYCL DEF 254 CIRCULAR SLOT ~\n Q215=${o.op ?? 0} ;MACHINING OPERATION ~\n Q219=${o.width ?? 12} ;SLOT WIDTH ~\n Q368=${o.allow ?? 0} ;ALLOWANCE FOR SIDE ~\n` +
  ` Q375=${o.dia ?? 80} ;PITCH CIRCLE DIA. ~\n Q367=${o.pos ?? 0} ;REF. SLOT POSITION ~\n Q216=+50 ;CENTER IN 1ST AXIS ~\n Q217=+50 ;CENTER IN 2ND AXIS ~\n` +
  ` Q376=${o.start ?? 0} ;STARTING ANGLE ~\n Q248=${o.len ?? 90} ;ANGULAR LENGTH ~\n Q378=${o.step ?? 0} ;STEPPING ANGLE ~\n Q377=${o.count ?? 1} ;NUMBER OF OPERATIONS ~\n` +
  ` Q207=500 ;FEED RATE FOR MILLING ~\n Q351=${o.climb ?? 1} ;CLIMB OR UP-CUT ~\n Q201=-10 ;DEPTH ~\n Q202=5 ;PLUNGING DEPTH ~\n Q369=0 ;ALLOWANCE FOR FLOOR ~\n` +
  ` Q206=150 ;FEED RATE FOR PLNGNG ~\n Q338=0 ;INFEED FOR FINISHING ~\n Q200=2 ;SET-UP CLEARANCE ~\n Q203=+0 ;SURFACE COORDINATE ~\n Q204=10 ;2ND SET-UP CLEARANCE ~\n` +
  ` Q366=0 ;PLUNGE ~\n Q385=500 ;FEED RATE FOR FINISHING`;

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
/** 피치 원 가운데 (c, c)인 원호의 반지름 차례 */
const radii = (a: Arc[], c: number): number[] => a.filter((x) => x.c[0] === c && x.c[1] === c).map((x) => x.r);
/** 사이클을 부른 블록(첫 원호를 낸 줄)이 낸 이동의 끝점 */
const cycleEnds = (p: NcProgram): [number, number, number][] => {
  const out: [number, number, number][] = [];
  const at = [...Array(p.moves.count).keys()].find((i) => p.moves.kind[i] === MOVE_ARC);
  if (at === undefined) return out;
  for (let i = 0; i < p.moves.count; i++) if (p.moves.line[i] === p.moves.line[at]) out.push(moveEnd(p.moves, i).map(r3) as [number, number, number]);
  return out;
};
const PI = r3(Math.PI);
const Q = r3(Math.PI / 2);

describe('Heidenhain 원호 홈 254(iTNC 530 사이클 설명서 5.5절)', () => {
  it('Q367 = 0: 피치 원 가운데 Q216·Q217·시작 각 0·각 길이 90 — 층마다 가운데 선 호 → 반너비 고리(하향 반시계), 끝은 2차 안전 거리에서 피치 원 가운데', () => {
    const p = prog(3, C254());
    expect(p.warnings).toEqual([]);
    const a = arcs(p);
    // 가운데 선(피치 원 반지름 40): 층마다 시작 끝 (90, 50)에서 끝 (50, 90)으로 +90°, 둘째 층 앞에 가운데 선으로 되돌아옴 −90°
    expect(a.filter((x) => x.r === 40).map((x) => [x.c, x.sweep, x.z])).toEqual([
      [[50, 50], Q, -5],
      [[50, 50], -Q, -5],
      [[50, 50], Q, -10],
    ]);
    // 반너비 12/2 − 3 = 3: 끝 원 반원(+π) → 안 호 37(끝 → 시작 −90°) → 시작 원 반원(+π) → 바깥 호 43(시작 → 끝 +90°) — 반시계 고리
    expect(a.filter((x) => x.r === 43 || x.r === 37).map((x) => [x.r, x.sweep, x.z])).toEqual([
      [37, -Q, -5],
      [43, Q, -5],
      [37, -Q, -10],
      [43, Q, -10],
    ]);
    expect(a.filter((x) => x.r === 3).map((x) => [x.c, x.sweep, x.z])).toEqual([
      [[50, 90], PI, -5],
      [[90, 50], PI, -5],
      [[50, 90], PI, -10],
      [[90, 50], PI, -10],
    ]);
    const ends = cycleEnds(p);
    // 공구 축으로 2차 안전 거리(0 + 10) → 시작 끝 위 → 안전 거리(2) → 첫 깊이(절입 Q206)
    expect(ends.slice(0, 4)).toEqual([
      [0, 0, 10],
      [90, 50, 10],
      [90, 50, 2],
      [90, 50, -5],
    ]);
    // 끝(156쪽): 2차 안전 거리로 올라 작업 평면에서 피치 원 가운데로
    expect(ends.slice(-2)).toEqual([
      [50, 90, 10],
      [50, 50, 10],
    ]);
  });

  it('너비가 공구 지름 두 배보다 크면 안에서 밖으로 여러 바퀴(156쪽), 여유 Q368이 있으면 마지막에 벽 다듬질 한 바퀴', () => {
    const p = prog(3, C254({ width: 30, allow: 0.5 }));
    expect(p.warnings).toEqual([]);
    // 거친 반너비: 3·9 그리고 15 − 3 − 0.5 = 11.5(옆 간격 = 공구 지름) → 다듬질 반너비 12
    expect(radii(arcs(p), 50).filter((r) => r > 40)).toEqual([43, 49, 51.5, 43, 49, 51.5, 52]);
    expect(radii(arcs(p), 50).filter((r) => r < 40)).toEqual([37, 31, 28.5, 37, 31, 28.5, 28]);
    // Q215 = 1(거친 깎기만)이면 다듬질 없음
    const rough = prog(3, C254({ width: 30, allow: 0.5, op: 1 }));
    expect(radii(arcs(rough), 50).filter((r) => r > 40)).toEqual([43, 49, 51.5, 43, 49, 51.5]);
  });

  it('상향(Q351 = −1)이면 고리가 시계(바깥 호 끝 → 시작, 반원 −π)', () => {
    const p = prog(3, C254({ climb: -1 }));
    expect(p.warnings).toEqual([]);
    const a = arcs(p);
    expect(
      a
        .filter((x) => x.r === 43 || x.r === 37)
        .map((x) => [x.r, x.sweep])
        .slice(0, 2),
    ).toEqual([
      [43, -Q],
      [37, Q],
    ]);
    const caps = a.filter((x) => x.r === 3);
    expect(caps).toHaveLength(4);
    expect(caps.every((x) => x.sweep === -PI)).toBe(true);
  });

  it('Q367 = 1·3: 공구 자리가 시작 끝·끝 끝 원 가운데(시작 각 Q376은 그 자리), 끝나면 공구 축으로만 2차 안전 거리', () => {
    // 공구 (90, 50)·시작 각 0 → 피치 원 가운데 (50, 50): Q367 = 0과 같은 홈
    const p1 = prog(3, C254({ pos: 1 }), '6 CYCL CALL', 'X+90 Y+50');
    expect(p1.warnings).toEqual([]);
    expect(arcs(p1)).toEqual(arcs(prog(3, C254())));
    expect(cycleEnds(p1).at(-1)).toEqual([50, 90, 10]);
    // Q367 = 3: 공구 (90, 50)이 끝 끝 → 홈은 −90°에서 0°까지(시작 끝 (50, 10))
    const p3 = prog(3, C254({ pos: 3 }), '6 CYCL CALL', 'X+90 Y+50');
    expect(p3.warnings).toEqual([]);
    expect(cycleEnds(p3).slice(1, 3)).toEqual([
      [50, 10, 10],
      [50, 10, 2],
    ]);
    expect(arcs(p3).filter((x) => x.r === 3)[0]!.c).toEqual([90, 50]);
    expect(cycleEnds(p3).at(-1)).toEqual([90, 50, 10]);
  });

  it('Q377 = 2·Q378 = 180: 둘째 홈은 피치 원 가운데 둘레로 180° 돌린 자리, 홈 사이는 2차 안전 거리', () => {
    const p = prog(3, C254({ count: 2, step: 180 }));
    expect(p.warnings).toEqual([]);
    const caps = new Set(arcs(p).filter((x) => x.r === 3).map((x) => `${x.c}`));
    expect(caps).toEqual(new Set(['50,90', '90,50', '50,10', '10,50']));
    const ends = cycleEnds(p);
    const i = ends.findIndex((e) => e[0] === 10 && e[1] === 50);
    expect(ends.slice(i - 1, i + 2)).toEqual([
      [50, 90, 10],
      [10, 50, 10],
      [10, 50, 2],
    ]);
  });

  it('M99로 불러도 같은 길, 공구가 홈보다 크거나 피치 원이 없으면 그리지 않고 알림(있는 틀)', () => {
    const m99 = prog(3, C254(), '6 L X+0 Y+0 R0 FMAX M99');
    expect(arcs(m99)).toEqual(arcs(prog(3, C254())));
    for (const p of [prog(7, C254()), prog(3, C254({ dia: 0 }))]) {
      expect(arcs(p)).toEqual([]);
      expect(p.warnings.some((w) => w.includes('CYCL DEF 254: 홈 크기(Q219·Q375)가 맞지 않음 — 그리지 않음'))).toBe(true);
    }
  });
});
