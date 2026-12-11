// Siemens 선반 나사 언더컷 CYCLE96(DIN 76) 꼴 A(495차 — README 360차 「근거 못 찾음」 줄을 근거 찾아 풂).
// 그 전까지는 「Siemens 사이클 CYCLE96은(는) 지원하지 않음(그리지 않음)」 알림만 하고 이동을 하나도 그리지 않았다.
// 근거: CYCLE96(DIATH, SPL, FORM)·꼴 A·B 바깥(보통·짧은 꼴)·C·D 안·M3~M68은 04.00판 4.6절 4-239~4-242(README 360차),
// DIN 76 바깥나사 표는 HEIDENHAIN CNC PILOT 640 사용 설명서 9.2절 615쪽(피치마다 I·K·R·W 30°), I는 같은 설명서 ICP 쪽
// 「Undercut depth (radius)」이고 예 `G25 H7 I1.15 K5.2 R0.8 W30 FP1.5`가 표 I(2.3)의 절반이라 표 I는 지름 차 — 반지름 깊이 I/2.
// 언더컷 자리(긴 축)·들어가고 나오는 길은 같은 언더컷 무리 CYCLE94(360차)와 같게 정한 것(README 495차)
import { describe, expect, it } from 'vitest';
import { FLAG_CYCLE, MOVE_ARC, MOVE_RAPID, moveEnd, type NcProgram } from '../../src/model';
import { parseSiemens } from '../../src/siemens';
import { makeSource } from '../../src/text';
import { languages, translate } from '../../site/i18n.mjs';

const run = (text: string, o: Record<string, unknown> = {}): NcProgram =>
  parseSiemens(makeSource(text), { lathe: true, latheDiameter: false, initialPosition: [100, 0, 100], ...o });
const NOTE = 'CYCLE96: 언더컷 자리(긴 축)는 사이클 앞 공구가 있는 쪽으로, 치수는 DIN 76 표(나사 지름의 보통 나사 피치)로, 깊이는 표 I의 절반(반지름)으로, 들어가고 나오는 길은 정해 그림';
// 496차: 꼴 C(안나사·보통 꼴)를 그리게 되어 FORM 알림 글이 「A·C(보통 꼴)가 아님」으로 바뀜 — U6 기대만 새 글로, 꼴 C는 undercut496이 셈
const FORM = 'CYCLE96: 언더컷 꼴(FORM)이 A·C(보통 꼴)가 아님 — 그리지 않음';
const DIA = 'CYCLE96: 나사 지름(DIATH)이 보통 나사 표(M3~M68)에 없음 — 그리지 않음';
const OLD = 'Siemens 사이클 CYCLE96은(는) 지원하지 않음(그리지 않음)';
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
const head = (x = 50, z = 100, more = ''): string => `G71 G18 G90 G95${more} T1 D1 S400 M3 F0.2\nG0 X${x} Z${z}\n`;
const T30 = Math.tan(30 * (Math.PI / 180));
/** DIN 76 바깥나사 표(HEIDENHAIN 615쪽): [I(지름 차), K, R] — P1.5 */
const ROW_15 = [2.3, 5.2, 0.8] as const;

/**
 * 꼴 A 언더컷 길. (x0, z0) = (나사 반지름, SPL), zs = 언더컷 쪽(+Z +1·−Z −1), 깊이 d = I/2.
 * 시작점 (긴 축 10, 반지름 2 밖) G0 → (K, 0) → 30도 경사 → 바닥 (·, −d) → 반지름 R 모서리 → 어깨 면 → (0, 2) → G0 시작점
 */
const aP = (x0: number, z0: number, [i, k, r]: readonly number[], zs = 1): (string | number)[][] => {
  const d = i / 2;
  const L = (g: string, a: number, rr: number): (string | number)[] => [g, r3(x0 + rr), r3(z0 + zs * a)];
  return [
    L('G0', 10, 2),
    L('G1', k, 0),
    L('G1', k - d / T30, -d),
    L('G1', r, -d),
    ['A', r3(x0 + r - d), r3(z0), r3(x0 + r - d), r3(z0 + zs * r), 90],
    L('G1', 0, 2),
    L('G0', 10, 2),
  ];
};

describe('CYCLE96 나사 언더컷 꼴 A(495차)', () => {
  it('U1 M10(P1.5): 시작점 → 30도 경사 → 바닥(반지름 깊이 1.15 = 표 2.3의 절반) → R0.8 → 어깨 면 → 시작점', () => {
    const p = run(`${head()}CYCLE96(10, 60, "A")\nM30`);
    expect(path(p)).toEqual(aP(5, 60, ROW_15));
  });

  it('U2 알림은 「정해 그림」 하나 — 「지원하지 않음」 없음', () => {
    const p = run(`${head()}CYCLE96(10, 60, "A")\nM30`);
    expect(warns(p)).toEqual([NOTE]);
    expect(warns(p)).not.toContain(OLD);
  });

  it.each([
    ['M3 — P0.5', 3, [0.8, 1.75, 0.2]],
    ['M24 — P3', 24, [4.4, 10.5, 1.6]],
    ['M68 — P6', 68, [8.3, 21, 3.2]],
  ] as const)('U3 표 줄 %s', (_n, dia, row) => {
    const p = run(`${head(100)}CYCLE96(${dia}, 60, "A")\nM30`);
    expect(warns(p)).toEqual([NOTE]);
    expect(path(p)).toEqual(aP(dia / 2, 60, row));
  });

  it('U4 공구가 SPL보다 −Z 쪽(Z20)이면 언더컷도 −Z 쪽', () => {
    const p = run(`${head(50, 20)}CYCLE96(10, 60, "A")\nM30`);
    expect(path(p)).toEqual(aP(5, 60, ROW_15, -1));
  });

  it('U5 DIAMON에서도 DIATH는 늘 지름 — 반지름 지정과 같은 길', () => {
    const p = run(`${head(100, 100, ' DIAMON')}CYCLE96(10, 60, "A")\nM30`);
    expect(warns(p)).toEqual([NOTE]);
    expect(path(p)).toEqual(aP(5, 60, ROW_15));
  });

  it.each([['B'], ['D'], ['a'], ['']])('U6 꼴 "%s"는 그리지 않고 알림 하나', (form) => {
    const p = run(`${head()}CYCLE96(10, 60, "${form}")\nM30`);
    expect(warns(p)).toEqual([FORM]);
    expect(cyc(p)).toEqual([]);
  });

  it.each([[25], [2], [70]])('U7 보통 나사 표에 없는 지름 %s는 그리지 않고 알림 하나', (dia) => {
    const p = run(`${head(100)}CYCLE96(${dia}, 60, "A")\nM30`);
    expect(warns(p)).toEqual([DIA]);
    expect(cyc(p)).toEqual([]);
  });

  it('U8 새 원문 셋은 네 언어에서 한글 없음', () => {
    for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko'))
      for (const w of [NOTE, FORM, DIA]) expect(translate(w, code), `${code}: ${w}`).not.toMatch(/[가-힣]/);
  });

  it('U9 사이클 뒤 모달 그대로 — 뒤 줄 X20은 앞 G0으로', () => {
    const p = run(`${head()}CYCLE96(10, 60, "A")\nX20\nM30`);
    const last = p.moves.count - 1;
    expect(p.moves.kind[last]).toBe(MOVE_RAPID);
    expect(p.moves.flags[last]! & FLAG_CYCLE).toBe(0);
    expect(r3(moveEnd(p.moves, last)[0]!)).toBe(20);
  });
});
