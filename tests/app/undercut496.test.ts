// Siemens 선반 나사 언더컷 CYCLE96(DIN 76) 꼴 C — 안나사·보통 꼴(496차 — 495차가 남긴 꼴 B·C·D를 근거 찾아 풂).
// 그 전까지 꼴 C는 「언더컷 꼴(FORM)이 A(바깥나사·보통 꼴)가 아님」 알림만 하고 이동을 하나도 그리지 않았다.
// 근거: DIN 76 안나사 표는 HEIDENHAIN CNC PILOT 640 사용 설명서 9.2절 615쪽 다음 쪽 「Internal thread」(피치마다 I·K·R·W 30°)와
// 같은 쪽 식 「깊이 = (N + I − K)/2」(N 호칭 지름·K 나사 골지름) — 언더컷은 골지름 D1에서 바닥 지름 N + I까지(반지름 깊이).
// 골지름은 ISO 68-1 기본 산형 D1 = N − (5√3/8)P. 꼴 B·D(짧은 꼴)는 글로 읽히는 공개 표가 없어 그대로 그리지 않음(README 496차).
import { describe, expect, it } from 'vitest';
import { FLAG_CYCLE, MOVE_ARC, MOVE_RAPID, moveEnd, type NcProgram } from '../../src/model';
import { parseSiemens } from '../../src/siemens';
import { makeSource } from '../../src/text';
import { languages, translate } from '../../site/i18n.mjs';

const run = (text: string, o: Record<string, unknown> = {}): NcProgram =>
  parseSiemens(makeSource(text), { lathe: true, latheDiameter: false, initialPosition: [100, 0, 100], ...o });
const NOTE_A = 'CYCLE96: 언더컷 자리(긴 축)는 사이클 앞 공구가 있는 쪽으로, 치수는 DIN 76 표(나사 지름의 보통 나사 피치)로, 깊이는 표 I의 절반(반지름)으로, 들어가고 나오는 길은 정해 그림';
const NOTE_C = 'CYCLE96: 안나사 언더컷 자리(긴 축)는 사이클 앞 공구가 있는 쪽으로, 치수는 DIN 76 안나사 표(나사 지름의 보통 나사 피치)로, 깊이는 나사 골지름에서 호칭 지름 + I까지(반지름)로, 들어가고 나오는 길은 정해 그림';
const FORM = 'CYCLE96: 언더컷 꼴(FORM)이 A·C(보통 꼴)가 아님 — 그리지 않음';
const DIA = 'CYCLE96: 나사 지름(DIATH)이 보통 나사 표(M3~M68)에 없음 — 그리지 않음';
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
const head = (x = 2, z = 100, more = ''): string => `G71 G18 G90 G95${more} T1 D1 S400 M3 F0.2\nG0 X${x} Z${z}\n`;
const T30 = Math.tan(30 * (Math.PI / 180));

/**
 * 언더컷 길. (x0, z0) = (윤곽 반지름, SPL), d = 반지름 깊이, xs = 가로 축 쪽(바깥 +1·안 −1), zs = 언더컷 쪽(+Z +1·−Z −1).
 * 시작점 (긴 축 10, 반지름 2 공구 쪽) G0 → (K, 0) → 30도 경사 → 바닥 (·, d 파고듦) → 반지름 R 모서리 → 어깨 면 → (0, 2) → G0 시작점
 */
const uP = (x0: number, z0: number, d: number, [k, r]: readonly number[], xs: number, zs = 1): (string | number)[][] => {
  const L = (g: string, a: number, rr: number): (string | number)[] => [g, r3(x0 + xs * rr), r3(z0 + zs * a)];
  return [
    L('G0', 10, 2),
    L('G1', k, 0),
    L('G1', k - d / T30, -d),
    L('G1', r, -d),
    ['A', r3(x0 + xs * (r - d)), r3(z0), r3(x0 + xs * (r - d)), r3(z0 + zs * r), 90],
    L('G1', 0, 2),
    L('G0', 10, 2),
  ];
};
/** 꼴 C(안나사): N 호칭 지름·P 피치·표 줄 [I(호칭 지름에 더하는 지름 몫), K, R] → 골지름 D1/2에서 (N + I − D1)/2만큼 바깥으로 */
const cP = (n: number, p: number, [i, k, r]: readonly number[], zs = 1): (string | number)[][] => {
  const d1 = n - ((5 * Math.sqrt(3)) / 8) * p;
  return uP(d1 / 2, 60, (n + i - d1) / 2, [k, r], -1, zs);
};
/** DIN 76 안나사 표(HEIDENHAIN 615쪽 다음 쪽): [I, K, R] — P1.5 */
const ROW_15 = [0.5, 7.8, 0.8] as const;

describe('CYCLE96 나사 언더컷 꼴 C(496차)', () => {
  it('C1 M10(P1.5): 골지름 8.376에서 안쪽 시작점 → 30도 경사 → 바닥 지름 10.5 → R0.8 → 어깨 면 → 시작점', () => {
    const p = run(`${head()}CYCLE96(10, 60, "C")\nM30`);
    expect(path(p)).toEqual(cP(10, 1.5, ROW_15));
  });

  it('C2 알림은 꼴 C 「정해 그림」 하나 — FORM 알림 없음', () => {
    const p = run(`${head()}CYCLE96(10, 60, "C")\nM30`);
    expect(warns(p)).toEqual([NOTE_C]);
  });

  it.each([
    ['M3 — P0.5', 3, 0.5, [0.3, 2.7, 0.2]],
    ['M24 — P3', 24, 3, [0.5, 15.2, 1.6]],
    ['M68 — P6', 68, 6, [0.5, 30, 3.2]],
  ] as const)('C3 안나사 표 줄 %s', (_n, dia, pitch, row) => {
    const p = run(`${head()}CYCLE96(${dia}, 60, "C")\nM30`);
    expect(warns(p)).toEqual([NOTE_C]);
    expect(path(p)).toEqual(cP(dia, pitch, row));
  });

  it('C4 공구가 SPL보다 −Z 쪽(Z20)이면 언더컷도 −Z 쪽', () => {
    const p = run(`${head(2, 20)}CYCLE96(10, 60, "C")\nM30`);
    expect(path(p)).toEqual(cP(10, 1.5, ROW_15, -1));
  });

  it('C5 DIAMON에서도 DIATH는 늘 지름 — 반지름 지정과 같은 길', () => {
    const p = run(`${head(4, 100, ' DIAMON')}CYCLE96(10, 60, "C")\nM30`);
    expect(warns(p)).toEqual([NOTE_C]);
    expect(path(p)).toEqual(cP(10, 1.5, ROW_15));
  });

  it.each([['B'], ['D'], ['a'], ['']])('C6 꼴 "%s"는 그리지 않고 새 FORM 알림 하나', (form) => {
    const p = run(`${head()}CYCLE96(10, 60, "${form}")\nM30`);
    expect(warns(p)).toEqual([FORM]);
    expect(cyc(p)).toEqual([]);
  });

  it('C7 꼴 C도 보통 나사 표에 없는 지름 25는 그리지 않고 DIA 알림 하나', () => {
    const p = run(`${head()}CYCLE96(25, 60, "C")\nM30`);
    expect(warns(p)).toEqual([DIA]);
    expect(cyc(p)).toEqual([]);
  });

  it('C8 꼴 A(M10)는 495차 길·알림 그대로', () => {
    const p = run(`${head(50)}CYCLE96(10, 60, "A")\nM30`);
    expect(warns(p)).toEqual([NOTE_A]);
    expect(path(p)).toEqual(uP(5, 60, 2.3 / 2, [5.2, 0.8], 1));
  });

  it('C9 새 원문 둘은 네 언어에서 한글 없음', () => {
    for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko'))
      for (const w of [NOTE_C, FORM]) expect(translate(w, code), `${code}: ${w}`).not.toMatch(/[가-힣]/);
  });
});
