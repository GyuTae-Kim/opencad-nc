// Siemens 선반 홈 깎기 CYCLE93(359차 — 리드가 정한 주제: CYCLE93 먼저, 시간이 남으면 CYCLE94·96).
// 그 전까지는 「Siemens 사이클 CYCLE93은(는) 지원하지 않음(그리지 않음)」 경고만 하고 이동을 하나도 그리지 않았다. 근거: SINUMERIK 840D/840Di/810D
// 프로그래밍 설명서 사이클(04.00판) 4.3절 4-214~4-222쪽 — 매개변수 차례(SPD, SPL, WIDG, DIAG, STA1, ANG1, ANG2, RCO1, RCO2, RCI1, RCI2, FAL1, FAL2,
// IDEP, DTB, VARI — 2006-11판은 _VRT를 더함), 순서(4-216·4-217 — 축과 나란한 절입마다 칩 끊기 1 mm 물러남, 둘째 자리부터 물러나기 전에 1 mm 비킴,
// ANG가 있으면 옆면 한 번, 여유를 윤곽과 나란히 가장자리에서 가운데로), 접근(4-218 — 바깥 홈은 긴 축 먼저·안 홈은 가로 축 먼저), RCO·RCI 부호와
// VARI 십의 자리(4-219 — 양수 반지름·음수 모따기, 10 아래 CHF·위 CHR), 알람 61002·61603·61000과 _ZSD[4](4-221), 예(4-222).
// VARI 일의 자리 뜻(설명서는 그림만)·공구 폭을 모를 때 폭 절입(IDEP 이하)·물러나는 길은 정한 것(README 359차)
import { describe, expect, it } from 'vitest';
import { FLAG_CYCLE, MOVE_ARC, MOVE_RAPID, moveEnd, moveStart, type NcProgram } from '../src/model';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';
import { languages, translate } from '../site/i18n.mjs';

const run = (text: string, o: Record<string, unknown> = {}): NcProgram =>
  parseSiemens(makeSource(text), { lathe: true, latheDiameter: false, initialPosition: [100, 0, 100], ...o });
const NOTE = 'CYCLE93: 공구 폭을 몰라 폭 절입은 IDEP 이하의 같은 몫으로, 가공 꼴(VARI 일의 자리)·물러나는 길은 설명서 그림으로 정해 그림';
const SHAPE = 'CYCLE93: 홈 모양이 맞지 않음(알람 61603) — 그리지 않음';
const D0 = 'CYCLE93: 공구 보정이 없음(D0 — 알람 61000) — 그리지 않음';
const warns = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''));
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const cyc = (p: NcProgram): number[] => {
  const out: number[] = [];
  for (let i = 0; i < p.moves.count; i++) if (p.moves.flags[i]! & FLAG_CYCLE) out.push(i);
  return out;
};
/** 사이클 이동: 직선은 [G0·G1, X(반지름), Z], 원호는 ['A', X, Z, 중심 X, 중심 Z, 각(도 — 크기)] */
const path = (p: NcProgram): (string | number)[][] =>
  cyc(p).map((i) => {
    const e = moveEnd(p.moves, i);
    if (p.moves.kind[i] !== MOVE_ARC) return [p.moves.kind[i] === MOVE_RAPID ? 'G0' : 'G1', r3(e[0]!), r3(e[2]!)];
    const a = p.moves.arc[i]!;
    return ['A', r3(e[0]!), r3(e[2]!), r3(p.arcs.center[a * 3]!), r3(p.arcs.center[a * 3 + 2]!), Math.abs(Math.round((p.arcs.sweep[a]! * 180) / Math.PI))];
  });
/** 원호 i가 (Z, X) 평면에서 Z → X 반시계(G3)면 1, 시계(G2)면 −1 — 시작·끝·중심으로 셈 */
const turn = (p: NcProgram, i: number): number => {
  const s = moveStart(p.moves, i);
  const e = moveEnd(p.moves, i);
  const a = p.moves.arc[i]!;
  const cx = p.arcs.center[a * 3]!;
  const cz = p.arcs.center[a * 3 + 2]!;
  return Math.sign((s[2]! - cz) * (e[0]! - cx) - (s[0]! - cx) * (e[2]! - cz));
};
const P = (k: string, x: number, z: number): (string | number)[] => [k, r3(x), r3(z)];
const head = (more = ''): string => `G71 G18 G90 G95 T1 D1 S400 M3 F0.2${more}\nG0 X50 Z10\n`;
const D = Math.PI / 180;

/** 길이·바깥·시작 왼쪽(VARI 1): X40 Z0에서 Z+ 쪽으로 폭 10·X− 쪽으로 깊이 5, IDEP 2 — 절입 셋(5/3씩), 폭은 2 이하 다섯 몫(자리 여섯) */
const SIMPLE = 'CYCLE93(40, 0, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 1)';
const simplePath = (): (string | number)[][] => {
  const plunge = (z: number, first: boolean): (string | number)[][] => [
    ...(first ? [] : [P('G0', 41, z)]),
    P('G1', 40 - 5 / 3, z),
    P('G0', 41 - 5 / 3, z),
    P('G1', 40 - 10 / 3, z),
    P('G0', 41 - 10 / 3, z),
    P('G1', 35, z),
    ...(first ? [P('G1', 41, z)] : [P('G0', 35, z - 1), P('G0', 41, z - 1)]),
  ];
  return [
    // 바깥 홈은 긴 축(Z) 먼저(4-218), 시작 자리는 윤곽에서 _VRT(0이면 1 mm) 밖
    P('G0', 50, 0),
    P('G0', 41, 0),
    ...plunge(0, true),
    ...[2, 4, 6, 8, 10].flatMap((z) => plunge(z, false)),
    // 다듬질: 가장자리에서 가운데로(시작 쪽 → 다른 쪽), 가운데에서 축과 나란히 물러남
    P('G0', 41, 0),
    P('G1', 40, 0),
    P('G1', 35, 0),
    P('G1', 35, 5),
    P('G0', 41, 5),
    P('G0', 41, 10),
    P('G1', 40, 10),
    P('G1', 35, 10),
    P('G1', 35, 5),
    P('G0', 41, 5),
  ];
};

describe('CYCLE93 선반 홈 깎기(359차)', () => {
  it('길이·바깥 홈(VARI 1): 자리마다 IDEP 이하 같은 절입(칩 끊기 1 mm 물러남) → 둘째 자리부터 1 mm 비키고 물러남 → 두 옆면에서 가운데로 다듬질', () => {
    const p = run(`${head()}${SIMPLE}\nM30`);
    expect(warns(p)).toEqual([NOTE]);
    expect(path(p)).toEqual(simplePath());
    // 사이클 뒤 모드·이송 그대로
    expect(p.moves.count).toBe(cyc(p).length + 1);
  });

  it('지름 지정(DIAMON): SPD·DIAG·IDEP(가로 축으로 재는 값)는 X처럼 지름 값 — 두 배로 준 값이 반지름 지정과 같은 길', () => {
    const p = run(`G71 G18 G90 G95 DIAMON T1 D1 S400 M3 F0.2\nG0 X100 Z10\nCYCLE93(80, 0, 10, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0, 1)\nM30`);
    expect(warns(p)).toEqual([NOTE]);
    expect(path(p)).toEqual(simplePath());
  });

  it('모서리: RCO1 1(바깥 반지름)·RCI1 1(바닥 반지름)·RCO2 −1·RCI2 −1(모따기 — VARI 1은 CHF·11은 CHR), 거친 깎기는 바닥 모서리 위에서 멈춤', () => {
    const p = run(`${head()}CYCLE93(40, 0, 10, 5, 0, 0, 0, 1, -1, 1, -1, 0, 0, 5, 0, 1)\nM30`);
    expect(warns(p)).toEqual([NOTE]);
    const h = Math.SQRT1_2;
    expect(path(p)).toEqual([
      P('G0', 50, 0),
      P('G0', 41, 0),
      // Z0: 바닥 반지름이 시작되는 X36에서 멈춤, Z10: 모따기가 시작되는 X35 + 1/√2
      P('G1', 36, 0),
      P('G1', 41, 0),
      P('G0', 41, 5),
      P('G1', 35, 5),
      P('G0', 35, 4),
      P('G0', 41, 4),
      P('G0', 41, 10),
      P('G1', 35 + h, 10),
      P('G0', 35 + h, 9),
      P('G0', 41, 9),
      // 다듬질 시작 쪽: 윤곽 위 Z−1에서 반지름 1 → 옆면 → 반지름 1 → 바닥 가운데
      P('G0', 41, -1),
      P('G1', 40, -1),
      ['A', 39, 0, 39, -1, 90],
      P('G1', 36, 0),
      ['A', 35, 1, 36, 1, 90],
      P('G1', 35, 5),
      P('G0', 41, 5),
      // 다른 쪽: 모따기 선 길이 1(CHF)
      P('G0', 41, 10 + h),
      P('G1', 40, 10 + h),
      P('G1', 40 - h, 10),
      P('G1', 35 + h, 10),
      P('G1', 35, 10 - h),
      P('G1', 35, 5),
      P('G0', 41, 5),
    ]);
    const arcs = cyc(p).filter((i) => p.moves.kind[i] === MOVE_ARC);
    // 바깥 모서리는 G2(Z → X 시계), 바닥 모서리는 G3
    expect(arcs.map((i) => turn(p, i))).toEqual([-1, 1]);
    // VARI 11: 모따기는 모서리에서 자르는 길이 1(CHR)
    const q = path(run(`${head()}CYCLE93(40, 0, 10, 5, 0, 0, 0, 1, -1, 1, -1, 0, 0, 5, 0, 11)\nM30`));
    expect(q.slice(-7)).toEqual([P('G0', 41, 11), P('G1', 40, 11), P('G1', 39, 10), P('G1', 36, 10), P('G1', 35, 9), P('G1', 35, 5), P('G0', 41, 5)]);
  });

  it('가로·바깥·시작 오른쪽(VARI 6) — 끝면 홈: X30 Z0에서 X− 쪽으로 폭 6·Z− 쪽으로 깊이 4, 접근은 긴 축 먼저', () => {
    const p = run(`${head()}CYCLE93(30, 0, 6, 4, 90, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 6)\nM30`);
    expect(warns(p)).toEqual([NOTE]);
    const plunge = (x: number, first: boolean): (string | number)[][] => [
      ...(first ? [] : [P('G0', x, 1)]),
      P('G1', x, -2),
      P('G0', x, -1),
      P('G1', x, -4),
      ...(first ? [P('G1', x, 1)] : [P('G0', x + 1, -4), P('G0', x + 1, 1)]),
    ];
    expect(path(p)).toEqual([
      P('G0', 50, 1),
      P('G0', 30, 1),
      ...plunge(30, true),
      ...plunge(28, false),
      ...plunge(26, false),
      ...plunge(24, false),
      P('G0', 30, 1),
      P('G1', 30, 0),
      P('G1', 30, -4),
      P('G1', 27, -4),
      P('G0', 27, 1),
      P('G0', 24, 1),
      P('G1', 24, 0),
      P('G1', 24, -4),
      P('G1', 27, -4),
      P('G0', 27, 1),
    ]);
  });

  it('길이·안·시작 왼쪽(VARI 3) — 구멍 안 홈: 접근은 가로 축(X) 먼저, X+ 쪽으로 깊이; _ZSD[4] = 1이면 첫 자리 뒤 물러남이 G0', () => {
    const call = 'CYCLE93(20, 0, 4, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 0, 3)';
    const want = [
      P('G0', 19, 10),
      P('G0', 19, 0),
      P('G1', 23, 0),
      P('G1', 19, 0),
      P('G0', 19, 4),
      P('G1', 23, 4),
      P('G0', 23, 3),
      P('G0', 19, 3),
      P('G0', 19, 0),
      P('G1', 20, 0),
      P('G1', 23, 0),
      P('G1', 23, 2),
      P('G0', 19, 2),
      P('G0', 19, 4),
      P('G1', 20, 4),
      P('G1', 23, 4),
      P('G1', 23, 2),
      P('G0', 19, 2),
    ];
    const p = run(`${head()}${call}\nM30`);
    expect(warns(p)).toEqual([NOTE]);
    expect(path(p)).toEqual(want);
    const g0 = path(run(`${head()}_ZSD[4]=1\n${call}\nM30`));
    expect(g0).toEqual(want.map((m, k) => (k === 3 ? ['G0', ...m.slice(1)] : m)));
  });

  it('설명서 예(4-222): 기울어진(STA1 5도) 바깥 길이 면 X35 Z60, 폭 30·깊이 25·옆면 10·20도·바닥 모따기 2·여유 1·IDEP 10·머무름 1초, VARI 5(시작 오른쪽)', () => {
    const p = run('N10 G0 G90 X50 Z65 T1 D1 S400 M3\nN20 G95 F0.2\nN30 CYCLE93(35, 60, 30, 25, 5, 10, 20, 0, 0, -2, -2, 1, 1, 10, 1, 5)\nN40 G0 G90 X50 Z65\nN50 M02');
    expect(warns(p)).toEqual(['단위 코드(G70/G71)가 없어 mm로 봄', NOTE]);
    const c5 = Math.cos(5 * D);
    const s5 = Math.sin(5 * D);
    // (Z, X): 폭 방향 t는 Z−(윤곽을 따라 5도 내려감), 깊이 방향 n은 X− 쪽 수직
    const t = [-c5, -s5];
    const n = [s5, -c5];
    const at = (tt: number, nn: number): number[] => [60 + tt * t[0]! + nn * n[0]!, 35 + tt * t[1]! + nn * n[1]!];
    const tan10 = Math.tan(10 * D);
    const tan20 = Math.tan(20 * D);
    // 첫 자리: 거친 바닥(깊이 25 − FAL1)과 옆면(FAL2만큼 안)의 모서리, 그 위 윤곽에서 1 mm 밖
    const q0 = at(24 * tan10 + 1 / Math.cos(10 * D), 24);
    const top = q0[1]! + 24 / c5 + 1;
    expect(path(p).slice(0, 2)).toEqual([P('G0', 50, q0[0]!), P('G0', top, q0[0]!)]);
    // 자리 셋(폭 14.95를 IDEP 10 이하 두 몫)마다 바닥에서 1초
    expect(p.stats.dwellTime).toBeCloseTo(3);
    // 다듬질은 두 가장자리(윤곽 위 시작점 X35 Z60과 폭 30 끝)에서 1 mm 밖 → 윤곽으로 G1
    const m = path(p);
    const dEnd = at(30, 0);
    const i1 = m.findIndex((x) => x[0] === 'G1' && x[1] === 35 && x[2] === 60);
    expect(m[i1 - 1]).toEqual(P('G0', 36, 60));
    const i2 = m.findIndex((x) => x[0] === 'G1' && x[1] === r3(dEnd[1]!) && x[2] === r3(dEnd[0]!));
    expect(m[i2 - 1]).toEqual(P('G0', dEnd[1]! + 1, dEnd[0]!));
    expect(i2).toBeGreaterThan(i1);
    // 모서리는 모따기뿐(원호 없음), 모든 이동 끝이 홈 바닥·옆면을 넘지 않음
    expect(m.some((x) => x[0] === 'A')).toBe(false);
    for (const i of cyc(p)) {
      const e = moveEnd(p.moves, i);
      const du = e[2]! - 60;
      const dv = e[0]! - 35;
      const tt = du * t[0]! + dv * t[1]!;
      const nn = du * n[0]! + dv * n[1]!;
      expect(nn, `${i}`).toBeLessThanOrEqual(25 + 1e-6);
      if (nn > 1e-6) {
        expect(tt, `${i}`).toBeGreaterThanOrEqual(nn * tan10 - 1e-6);
        expect(tt, `${i}`).toBeLessThanOrEqual(30 - nn * tan20 + 1e-6);
      }
    }
    // 사이클 뒤 N40 G0 X50 Z65
    expect(moveEnd(p.moves, p.moves.count - 1).map(r3)).toEqual([50, 0, 65]);
  });

  it('프레임 TRANS를 따른다', () => {
    const p = run(`${head()}TRANS Z-20\n${SIMPLE}\nM30`);
    expect(path(p)).toEqual(simplePath().map((m) => [m[0]!, m[1]!, r3((m[2] as number) - 20)]));
  });

  it('그리지 않는 것: VARI(알람 61002 — 일의 자리 1~8·십의 자리 0·1), 홈 크기 없음, 홈 모양(알람 61603 — 바닥 폭 0 이하·모서리가 넘침·끝면 홈을 긴 축과 나란한 윤곽에), D0(알람 61000) — 모두 네 언어로', () => {
    const W = (call: string, d = 'D1'): string[] => warns(run(`G71 G18 G90 G95 T1 ${d} S400 M3 F0.2\nG0 X50 Z10\n${call}\nM30`));
    const cases: [string, string][] = [
      ['CYCLE93(40, 0, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 9)', 'CYCLE93: 가공 종류(VARI = 9)가 맞지 않음 — 그리지 않음'],
      ['CYCLE93(40, 0, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 21)', 'CYCLE93: 가공 종류(VARI = 21)가 맞지 않음 — 그리지 않음'],
      ['CYCLE93(40, 0, 10, 5)', 'CYCLE93: 가공 종류(VARI = 0)가 맞지 않음 — 그리지 않음'],
      ['CYCLE93(40, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 1)', 'CYCLE93: 홈 크기(WIDG = 0, DIAG = 5)가 맞지 않음 — 그리지 않음'],
      ['CYCLE93(40, 0, 4, 5, 0, 30, 30, 0, 0, 0, 0, 0, 0, 2, 0, 1)', SHAPE],
      ['CYCLE93(40, 0, 10, 5, 0, 0, 0, 0, 0, 6, 6, 0, 0, 2, 0, 1)', SHAPE],
      ['CYCLE93(40, 0, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 2)', SHAPE],
    ];
    for (const [call, w] of cases) expect(W(call), call).toEqual([w]);
    expect(W(SIMPLE, 'D0')).toEqual([D0]);
    for (const [call] of cases) expect(cyc(run(`${head()}${call}\nM30`)), call).toEqual([]);
    const all = [...cases.map((c) => c[1]), D0, NOTE];
    for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko')) for (const w of all) expect(translate(w, code), `${code}: ${w}`).not.toMatch(/[가-힣]/);
  });

  it('이동 한도: 아주 작은 IDEP는 한도에서 멈추고 한 번 알린 뒤 다음 줄을 읽지 않는다', () => {
    const LIMIT = 300;
    const p = run(`${head()}CYCLE93(40, 0, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.0001, 0, 1)\nG0 X100\nM30`, { maxMoves: LIMIT });
    expect(p.moves.count).toBeLessThanOrEqual(LIMIT);
    expect(p.warnings.filter((w) => w.includes(`이동이 ${LIMIT}개를 넘어 나머지는 읽지 않음`))).toHaveLength(1);
    expect(moveEnd(p.moves, p.moves.count - 1)[0]).not.toBe(100);
  });
});
