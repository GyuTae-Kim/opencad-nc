import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { parseHeidenhain } from '../src/heidenhain';
import { parseSiemens } from '../src/siemens';
import { FLAG_MACHINE_EST, moveEnd, type NcProgram } from '../src/model';
import { makeSource } from '../src/text';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const ends = (p: NcProgram): number[][] => {
  const out: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) out.push(moveEnd(p.moves, i).map(r3));
  return out;
};
const holes = (p: NcProgram, which: 'top' | 'bottom' = 'top'): number[][] => {
  const out: number[][] = [];
  const a = which === 'top' ? p.holes.top : p.holes.bottom;
  for (let h = 0; h < p.holes.count; h++) out.push([0, 1, 2].map((k) => r3(a[h * 3 + k]!)));
  return out;
};
const H = (body: string): string => `0 BEGIN PGM T MM\n1 TOOL CALL 1 Z S1000\n2 L X+0 Y+0 Z+10 R0 FMAX\n${body}\n99 END PGM T MM`;

describe('Heidenhain 좌표 변환 사이클', () => {
  it('7 원점 이동 + 10 회전: 원점 둘레로 돌고, ROT+0으로 끝', () => {
    const p = parseHeidenhain(
      H(`3 CYCL DEF 7.0 DATUM SHIFT
4 CYCL DEF 7.1 X+50
5 CYCL DEF 10.0 ROTATION
6 CYCL DEF 10.1 ROT+90
7 L X+10 Y+0 R0 F200
8 CYCL DEF 10.0 ROTATION
9 CYCL DEF 10.1 ROT+0
10 L X+10 Y+0 R0 F200`),
    );
    expect(ends(p)).toEqual([
      [50, 10, 10],
      [60, 0, 10],
    ]);
    expect(p.warnings.filter((w) => w.includes('지원하지 않음'))).toEqual([]);
  });

  it('8 대칭: 축을 뒤집고 원호 방향도 뒤집는다, 8.1에 축이 없으면 끔', () => {
    const p = parseHeidenhain(
      H(`3 CYCL DEF 8.0 MIRROR IMAGE
4 CYCL DEF 8.1 X
5 L X+10 Y+0 R0 F200
6 CC X+10 Y+10
7 C X+20 Y+10 DR+
8 CYCL DEF 8.0 MIRROR IMAGE
9 CYCL DEF 8.1
10 L X+5 Y+5 R0 F200`),
    );
    const e = ends(p);
    expect(e[0]).toEqual([-10, 0, 10]);
    expect(e[1]).toEqual([-20, 10, 10]);
    expect(Math.sign(p.arcs.sweep[0]!)).toBe(-1);
    expect(Array.from(p.arcs.center.slice(0, 2))).toEqual([-10, 10]);
    expect(e[2]).toEqual([5, 5, 10]);
  });

  it('11 배율·26 축별 배율(중심), TRANS DATUM AXIS·RESET', () => {
    const p = parseHeidenhain(
      H(`3 CYCL DEF 11.0 SCALING
4 CYCL DEF 11.1 SCL 2
5 L X+10 Y+5 R0 F200
6 CYCL DEF 11.0 SCALING
7 CYCL DEF 11.1 SCL 1
8 CYCL DEF 26.0 AXIS-SPECIFIC SCALING
9 CYCL DEF 26.1 X2 Y0.5 CCX+10 CCY+0
10 L X+20 Y+10 R0 F200
11 CYCL DEF 26.0 AXIS-SPECIFIC SCALING
12 CYCL DEF 26.1 X1 Y1
13 TRANS DATUM AXIS X+100 Y+0
14 L X+1 Y+1 R0 F200
15 TRANS DATUM RESET
16 L X+2 Y+2 R0 F200`),
    );
    expect(ends(p)).toEqual([
      [20, 10, 10],
      [30, 5, 10],
      [101, 1, 10],
      [2, 2, 10],
    ]);
  });

  it('회전 중 드릴 사이클 구멍 자리도 돌고, M91은 변환 밖(안전 높이)', () => {
    const p = parseHeidenhain(
      H(`3 CYCL DEF 10.0 ROTATION
4 CYCL DEF 10.1 ROT+90
5 CYCL DEF 200 DRILLING ~
   Q200=+2 ;SET-UP ~
   Q201=-5 ;DEPTH ~
   Q206=+100 ;FEED ~
   Q202=+0 ;PLUNGE ~
   Q203=+0 ;SURFACE ~
   Q204=+20 ;2ND SET-UP
6 L X+30 Y+0 R0 FMAX M99
7 L Z-5 R0 FMAX M91`),
    );
    expect(holes(p)).toEqual([[0, 30, 2]]);
    expect(p.moves.flags[p.moves.count - 1]! & FLAG_MACHINE_EST).toBe(FLAG_MACHINE_EST);
    expect(ends(p).slice(-1)[0]!.slice(0, 2)).toEqual([0, 30]);
  });
});

describe('G68.2 기울인 작업 평면(Fanuc)·G268(Haas)', () => {
  const T = `G21 G17 G90 G54
G0 X0 Y0 Z50
G68.2 X0 Y0 Z0 I0 J45 K0
G53.1
G1 X10 Y0 Z0 F100
G1 X0 Y10 Z0
G81 X0 Y0 Z-10 R2 F100
G80
G69
G0 Z50`;

  it('블록의 X·Y·Z·I·J·K는 이동이 아니고, 이후 좌표는 X축 둘레 45도 기운 평면에서', () => {
    const p = parseGcode(T, { initialPosition: [0, 0, 50] });
    const e = ends(p);
    expect(e[0]).toEqual([10, 0, 0]);
    expect(e[1]).toEqual([0, 7.071, 7.071]);
    // 드릴은 기운 공구 축 방향: R2 = (0,-1.414,1.414), 바닥 -10 = (0,7.071,-7.071)
    expect(holes(p)).toEqual([[0, -1.414, 1.414]]);
    expect(holes(p, 'bottom')).toEqual([[0, 7.071, -7.071]]);
    // G69 뒤 Z만 주면 X·Y는 마지막 구멍의 R 점 자리 그대로
    expect(e[e.length - 1]).toEqual([0, -1.414, 50]);
    expect(p.warnings.filter((w) => w.includes('G68.2') || w.includes('G53.1'))).toEqual([]);
  });

  it('Haas G268 Q313은 G68.2와 같고, G269로 끈다', () => {
    const h = parseGcode(T.replace('G68.2 X0 Y0 Z0 I0 J45 K0', 'G268 X0 Y0 Z0 I0 J45 K0 Q313').replace('G69', 'G269'), { dialect: 'haas', initialPosition: [0, 0, 50] });
    expect(ends(h)[1]).toEqual([0, 7.071, 7.071]);
    expect(ends(h).slice(-1)[0]).toEqual([0, -1.414, 50]);
  });
});

describe('572차 기운 평면의 원형 포켓', () => {
  it('G268 아래 G12의 공구 중심 원은 포켓 − 공구 반지름 그대로(전에는 비친 배율로 나눠 J60에서 13.33)', () => {
    const p = parseGcode('%\nO1\nG21 G90 G17 G94\nT1 M6\nS1000 M3\nG268 X0 Y0 Z0 I0 J60. K0 Q313\nG0 X0 Y0 Z2.\nG1 Z-1. F100\nG12 I20. D1\nG269\nM30\n%', { dialect: 'haas', initialPosition: [0, 0, 50], toolTable: { 1: { radius: 5 } } });
    expect(Math.max(...ends(p).map((e) => e[0]!))).toBe(15);
  });
});

describe('Siemens ROT X: 기운 프레임의 드릴 사이클', () => {
  it('공구 축도 함께 기운다', () => {
    const p = parseSiemens(makeSource(`G71 G90 G17 G0 X0 Y0 Z50\nROT X45\nG0 X0 Y0\nCYCLE81(10, 0, 2, -10)\nROT`), { initialPosition: [0, 0, 50] });
    expect(holes(p)).toEqual([[0, -1.414, 1.414]]);
    expect(holes(p, 'bottom')).toEqual([[0, 7.071, -7.071]]);
  });
});

describe('572차 Heidenhain 기울인 작업 평면(PLANE·사이클 19) — 손셈', () => {
  const run = (body: string): NcProgram => parseHeidenhain(H(body));
  /** 기운 평면의 원점·+X 10·+Y 10·+Z 10이 간 자리 */
  const axes = (def: string): number[][] => ends(run(`${def}\nL X+0 Y+0 Z+0 FMAX\nL X+10 F200\nL X+0 Y+10\nL Y+0 Z+10`)).slice(-3);
  const A90 = [[10, 0, 0], [0, 0, 10], [0, -10, 0]];

  it('SPATIAL은 기계 고정 축 둘레 A → B → C, 같은 평면을 적는 EULER·VECTOR·POINTS·사이클 19·RELATIVE가 같다(전에는 모두 기울이지 않고 그림)', () => {
    expect(axes('PLANE SPATIAL SPA+90 SPB+0 SPC+0 STAY')).toEqual(A90);
    expect(axes('PLANE EULER EULPR+0 EULNU90 EULROT0 TURN MB MAX FMAX')).toEqual(A90);
    // 벡터 길이는 상관없다
    expect(axes('PLANE VECTOR BX2 BY0 BZ0 NX0 NY-0.5 NZ0 STAY')).toEqual(A90);
    expect(axes('PLANE POINTS P1X+0 P1Y+0 P1Z+20 P2X+30 P2Y+0 P2Z+20 P3X+0 P3Y+0 P3Z+50 MOVE DIST50 F500')).toEqual(A90);
    expect(axes('CYCL DEF 19.0 WORKING PLANE\nCYCL DEF 19.1 A+90 B+0 C+0')).toEqual(A90);
    expect(axes('PLANE SPATIAL SPA+45 SPB+0 SPC+0 STAY\nPLANE RELATIVE SPA+45 STAY')).toEqual(A90);
    // A 90 뒤 C 90: X → Y, Y → Z, Z → X. 차례가 거꾸로면 다르다
    const AC = [[0, 10, 0], [0, 0, 10], [10, 0, 0]];
    expect(axes('PLANE SPATIAL SPA+90 SPB+0 SPC+90 STAY')).toEqual(AC);
    expect(axes('PLANE EULER EULPR+90 EULNU+90 EULROT+0 STAY')).toEqual(AC);
    // RELATIVE는 기운 축 둘레: A90 뒤 기운 Y(= 화면 Z) 둘레 90도
    expect(axes('PLANE SPATIAL SPA+90 SPB+0 SPC+0 STAY\nPLANE RELATIVE SPB+90 STAY')).toEqual([[0, 10, 0], [0, 0, 10], [10, 0, 0]]);
    // 새 PLANE은 앞 평면을 대신한다
    expect(axes('PLANE SPATIAL SPA+30 SPB+10 SPC+0 STAY\nPLANE SPATIAL SPA+90 SPB+0 SPC+0 STAY')).toEqual(A90);
  });

  it('활성 원점 둘레로 기울고, 그 뒤 원점 이동은 기운 좌표계로, RESET은 기울이기 전 원점으로(공구 자리는 그대로)', () => {
    const p = run(`CYCL DEF 7.0
CYCL DEF 7.1 X+100
PLANE SPATIAL SPA+0 SPB+0 SPC+90 STAY
L X+10 FMAX
CYCL DEF 7.0
CYCL DEF 7.1 X+5
L X+0 Y+0 FMAX
PLANE RESET STAY
L Y+0 FMAX
L X+0 FMAX`);
    // 7 X+100 → (0,0)은 새 좌표로 (-100, 0). C90에서는 (0, 100)이라 X+10만 적으면 Y는 그대로
    expect(ends(p)).toEqual([[0, 10, 10], [100, 5, 10], [100, 0, 10]]);
    // 사이클 19도 0도나 빈 정의(NO ENT)로 끈다
    for (const off of ['CYCL DEF 19.1 A+0 B+0 C+0', 'CYCL DEF 19.1', 'PLANE RESET MOVE']) expect(ends(run(`CYCL DEF 19.1 A+90 B+0 C+0\n${off}\nL Y+10 FMAX`)), off).toEqual([[0, 10, 10]]);
  });

  it('구멍은 기운 공구 축으로, 회전·대칭 사이클은 기운 평면 안에서, RND·CHF도 그 평면에서', () => {
    const drill = 'CYCL DEF 200 DRILLING Q200=2 Q201=-10 Q206=100 Q202=10 Q210=0 Q203=+0 Q204=20 Q211=0';
    const p = run(`PLANE SPATIAL SPA+90 SPB+0 SPC+0 STAY\nCYCL DEF 10.0\nCYCL DEF 10.1 ROT+90\n${drill}\nL X+10 Y+0 Z+20 FMAX M99`);
    expect([holes(p), holes(p, 'bottom')]).toEqual([[[0, -2, 10]], [[0, 10, 10]]]);
    const c = run('PLANE SPATIAL SPA+90 SPB+0 SPC+0 STAY\nL X+0 Y+0 Z+0 FMAX\nL X+10 F100\nRND R2\nL Y+10\nCHF 1\nL X+0');
    const e = ends(c);
    // 앞 직선은 X8에서 끝나고, 호는 (10, 0, 2)에서, 모따기는 (10, 0, 9) → (9, 0, 10)
    expect(e.filter(([, , z], i) => i === 1 || z === 2 || z! >= 9)).toEqual([[8, 0, 0], [10, 0, 2], [10, 0, 9], [9, 0, 10], [0, 0, 10]]);
    expect(e.slice(2, 20).every(([x, y, z]) => y === 0 && Math.abs(Math.hypot(x! - 8, z! - 2) - 2) < 2e-3)).toBe(true);
    expect(c.warnings.some((w) => /RND|CHF/.test(w))).toBe(false);
  });

  it('DIN/ISO G80·PLANE도 같다. 기계 회전축 각(AXIAL)·그림에만 뜻이 있는 PROJECTED·값이 빠진 것은 기울이지 않고 알린다', () => {
    const iso = parseHeidenhain('%T G71 *\nN10 G99 T1 L+0 R+5 *\nN20 T1 G17 S1000 *\nN30 G00 G90 G40 X+0 Y+0 Z+0 *\nN40 G80 A+90 B+0 C+0 *\nN50 G01 Y+10 F100 *\nN60 G80 *\nN70 PLANE SPATIAL SPA+0 SPB+90 SPC+0 STAY *\nN80 G01 X+10 *\nN99999999 %T G71 *\n');
    // B90의 +X는 화면 -Z: 끈 자리 (0, 0, 10)은 X-10이라 X+10은 (0, 0, -10)
    expect(ends(iso)).toEqual([[0, 0, 10], [0, 0, -10]]);
    const q = run('PLANE AXIAL B-45 STAY\nPLANE PROJECTED PROPR+24 PROMIN+24 PROROT+30 STAY\nPLANE SPATIAL SPA+27\nPLANE VECTOR BX1 BY0 BZ0 NX1 NY0 NZ0 STAY\nL X+10');
    expect(ends(q)).toEqual([[10, 0, 10]]);
    expect(q.warnings.filter((w) => w.includes('블록은 지원하지 않음'))).toHaveLength(4);
  });
});
