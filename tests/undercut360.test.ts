// Siemens 선반 언더컷 CYCLE94(360차 — 리드가 정한 주제: CYCLE94·CYCLE96, 근거 표 먼저).
// 그 전까지는 「Siemens 사이클 CYCLE94은(는) 지원하지 않음(그리지 않음)」 경고만 하고 이동을 하나도 그리지 않았다. 근거: SINUMERIK 840D/840Di/810D
// 프로그래밍 설명서 사이클(04.00판) 4.4절 4-223~4-226쪽 — CYCLE94(SPD, SPL, FORM), DIN 509 E·F(보통 하중·완성 지름 3 mm 넘음), 차례(4-224 — 사이클이
// 셈한 시작점으로 G0 → 사이클 앞 이송으로 언더컷 윤곽 → G0 시작점), 시작점(4-225 — 완성 지름에서 2 mm·긴 축 완성 치수에서 10 mm), 알람 61601·61609·61000.
// 치수는 Siemens 설명서에 표가 없어 공개된 DIN 509 표(HEIDENHAIN MANUALplus 620 사용 설명서 9.2절 581쪽 — 지름마다 깊이 I·폭 K·반지름 R·각 W 15°,
// F는 면 깊이 P·가로 각 A 8°)로. 언더컷 자리(날 끝 방향 — 기계 공구 표)·모양을 잇는 길은 정한 것(README 360차)
import { describe, expect, it } from 'vitest';
import { FLAG_CYCLE, MOVE_ARC, MOVE_RAPID, moveEnd, moveStart, type NcProgram } from '../src/model';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';
import { languages, translate } from '../site/i18n.mjs';

const run = (text: string, o: Record<string, unknown> = {}): NcProgram =>
  parseSiemens(makeSource(text), { lathe: true, latheDiameter: false, initialPosition: [100, 0, 100], ...o });
const NOTE = 'CYCLE94: 날 끝 방향을 몰라 언더컷 자리는 사이클 앞 공구가 있는 쪽으로, 치수는 DIN 509 표(완성 지름)로, 들어가고 나오는 길은 정해 그림';
const FORM = 'CYCLE94: 언더컷 꼴(FORM)이 E·F가 아님(알람 61609) — 그리지 않음';
const SMALL = 'CYCLE94: 완성 지름이 3 mm보다 작음(알람 61601) — 그리지 않음';
const D0 = 'CYCLE94: 공구 보정이 없음(D0 — 알람 61000) — 그리지 않음';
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
const head = (x = 50, z = 100, more = ''): string => `G71 G18 G90 G95 T1 D1 S400 M3 F0.2${more}\nG0 X${x} Z${z}\n`;
const D = Math.PI / 180;
const T15 = Math.tan(15 * D);
const T8 = Math.tan(8 * D);
/** DIN 509 표(HEIDENHAIN 581쪽): [깊이 I, 폭 K, 반지름 R, F의 면 깊이 P] — 완성 지름 >18~80 mm */
const ROW_18_80 = [0.3, 2.5, 0.6, 0.2] as const;

/**
 * E 언더컷 길. (x0, z0) = (완성 반지름, SPL), xs·zs = 언더컷 쪽(바깥 +1·안 −1, +Z 쪽 +1·−Z 쪽 −1).
 * 지역 좌표 (a = 어깨 면에서 긴 축으로, r = 완성 지름에서 공구 쪽으로): 시작점 (10, 2) G0 → 경사 끝 (K, 0) → 경사 15도 → 바닥 (·, −I) →
 * 반지름 R 모서리 → 어깨 면 (0, ·) → (0, 2) → G0 시작점
 */
const eP = (x0: number, z0: number, [i, k, r]: readonly number[], xs = 1, zs = 1): (string | number)[][] => {
  const L = (g: string, a: number, rr: number): (string | number)[] => P(g, x0 + xs * rr, z0 + zs * a);
  return [
    L('G0', 10, 2),
    L('G1', k, 0),
    L('G1', k - i / T15, -i),
    L('G1', r, -i),
    ['A', r3(x0 + xs * (r - i)), r3(z0), r3(x0 + xs * (r - i)), r3(z0 + zs * r), 90],
    L('G1', 0, 2),
    L('G0', 10, 2),
  ];
};
/** F 언더컷 길: E와 같고 어깨 면을 P만큼 8도로 파고 들어감 — 바닥과 면 파기 선(꺾임 98도) 사이 반지름 R, 파기 선은 면 위 (0, −I + P/tan 8°)에서 끝남 */
const fP = (x0: number, z0: number, [i, k, r, pf]: readonly number[]): (string | number)[][] => {
  const tl = r * Math.tan(49 * D);
  const s8 = Math.sin(8 * D);
  const c8 = Math.cos(8 * D);
  return [
    P('G0', x0 + 2, z0 + 10),
    P('G1', x0, z0 + k),
    P('G1', x0 - i, z0 + k - i / T15),
    P('G1', x0 - i, z0 - pf + tl),
    ['A', r3(x0 - i + tl * c8), r3(z0 - pf + tl * s8), r3(x0 - i + r), r3(z0 - pf + tl), 98],
    P('G1', x0 - i + pf / T8, z0),
    P('G1', x0 + 2, z0),
    P('G0', x0 + 2, z0 + 10),
  ];
};

describe('CYCLE94 선반 언더컷(360차)', () => {
  it('E 바깥·+Z 쪽: 시작점 G0 → 경사 끝 → 15도 경사 → 바닥 → 반지름 R(어깨 면 위로 이어짐) → 어깨 면 → G0 시작점, 지름 40은 표 >18~80(0.3·2.5·0.6)', () => {
    const p = run(`${head()}CYCLE94(20, 60, "E")\nM30`);
    expect(warns(p)).toEqual([NOTE]);
    expect(path(p)).toEqual(eP(20, 60, ROW_18_80));
    // 모서리 원호는 Z → X 시계(G2), 사이클 뒤 모드·위치 그대로(다음 줄 X60 Z120은 G0)
    const arcs = cyc(p).filter((i) => p.moves.kind[i] === MOVE_ARC);
    expect(arcs.map((i) => turn(p, i))).toEqual([-1]);
    const q = run(`${head()}CYCLE94(20, 60, "E")\nX60 Z120\nM30`);
    const last = q.moves.count - 1;
    expect(q.moves.kind[last]).toBe(MOVE_RAPID);
    expect(q.moves.flags[last]! & FLAG_CYCLE).toBe(0);
    expect(moveEnd(q.moves, last).map(r3)).toEqual([60, 0, 120]);
    expect(q.moves.count).toBe(cyc(q).length + 2);
  });

  it('지름 지정(DIAMON): SPD는 X처럼 지름 값 — 40을 준 길이 반지름 지정 20과 같음', () => {
    const p = run(`G71 G18 G90 G95 DIAMON T1 D1 S400 M3 F0.2\nG0 X100 Z100\nCYCLE94(40, 60, "E")\nM30`);
    expect(warns(p)).toEqual([NOTE]);
    expect(path(p)).toEqual(eP(20, 60, ROW_18_80));
  });

  it('완성 지름마다 DIN 509 표의 줄(3 → 0.1·1·0.2, >3~10 → 0.2·2·0.2, >10~18 → 0.2·2·0.6, >18~80 → 0.3·2.5·0.6, >80 → 0.4·4·1)', () => {
    const rows: [number, number[]][] = [
      [3, [0.1, 1, 0.2]],
      [8, [0.2, 2, 0.2]],
      [10, [0.2, 2, 0.2]],
      [10.5, [0.2, 2, 0.6]],
      [18, [0.2, 2, 0.6]],
      [18.5, [0.3, 2.5, 0.6]],
      [80, [0.3, 2.5, 0.6]],
      [100, [0.4, 4, 1]],
    ];
    for (const [d, row] of rows) {
      const p = run(`G71 G18 G90 G95 DIAMON T1 D1 S400 M3 F0.2\nG0 X200 Z100\nCYCLE94(${d}, 60, "E")\nM30`);
      expect(warns(p), `${d}`).toEqual([NOTE]);
      expect(path(p), `${d}`).toEqual(eP(d / 2, 60, row));
    }
  });

  it('F: 어깨 면도 P(0.2)만큼 8도로 파고 들어감 — 바닥과 면 파기 선 사이 반지름 0.6(98도)', () => {
    const p = run(`${head()}CYCLE94(20, 60, "F")\nM30`);
    expect(warns(p)).toEqual([NOTE]);
    expect(path(p)).toEqual(fP(20, 60, ROW_18_80));
    // 모든 이동 끝이 어깨 면 안쪽으로 P를, 완성 지름 아래로 I를 넘지 않음
    for (const i of cyc(p)) {
      const e = moveEnd(p.moves, i);
      expect(e[2]!, `${i}`).toBeGreaterThanOrEqual(60 - 0.2 - 1e-9);
      expect(e[0]!, `${i}`).toBeGreaterThanOrEqual(20 - 0.3 - 1e-9);
    }
  });

  it('언더컷 자리는 사이클 앞 공구가 있는 쪽: 안(구멍)·−Z 쪽, 바깥·−Z 쪽, 안·+Z 쪽', () => {
    expect(path(run(`${head(5, 0)}CYCLE94(15, 30, "E")\nM30`))).toEqual(eP(15, 30, ROW_18_80, -1, -1));
    expect(path(run(`${head(50, 0)}CYCLE94(15, 30, "E")\nM30`))).toEqual(eP(15, 30, ROW_18_80, 1, -1));
    expect(path(run(`${head(5, 50)}CYCLE94(15, 30, "E")\nM30`))).toEqual(eP(15, 30, ROW_18_80, -1, 1));
  });

  it('설명서 예(4-226): T25 D3 · G0 G90 Z100 X50 · CYCLE94(20, 60, "E") — 지름 지정이면 완성 지름 20(표 >18~80)', () => {
    const p = run('N10 T25 D3 S300 M3 G95 F0.3\nN20 G0 G90 Z100 X50\nN30 CYCLE94(20, 60, "E")\nN40 G90 G0 Z100 X50\nN50 M02', { latheDiameter: true });
    expect(warns(p)).toEqual(['단위 코드(G70/G71)가 없어 mm로 봄', NOTE]);
    expect(path(p)).toEqual(eP(10, 60, ROW_18_80));
    expect(moveEnd(p.moves, p.moves.count - 1).map(r3)).toEqual([25, 0, 100]);
  });

  it('인치(G70): 표와 시작점 거리(mm)를 인치로 바꿈 — 완성 지름 2 in = 50.8 mm(표 >18~80)', () => {
    const p = run(`G70 G18 G90 G95 T1 D1 S400 M3 F0.01\nG0 X2 Z4\nCYCLE94(1, 2, "E")\nM30`);
    expect(p.units).toBe('inch');
    expect(warns(p)).toEqual([NOTE]);
    const m = path(p);
    expect(m[0]).toEqual(P('G0', 1 + 2 / 25.4, 2 + 10 / 25.4));
    expect(m[1]).toEqual(P('G1', 1, 2 + 2.5 / 25.4));
    expect(m[2]).toEqual(P('G1', 1 - 0.3 / 25.4, 2 + (2.5 - 0.3 / T15) / 25.4));
  });

  it('프레임 TRANS를 따른다', () => {
    const p = run(`${head()}TRANS Z-20\nCYCLE94(20, 60, "E")\nM30`);
    expect(path(p)).toEqual(eP(20, 60, ROW_18_80).map((m) => (m[0] === 'A' ? ['A', m[1]!, r3((m[2] as number) - 20), m[3]!, r3((m[4] as number) - 20), m[5]!] : [m[0]!, m[1]!, r3((m[2] as number) - 20)])));
  });

  it('그리지 않는 것: FORM이 E·F가 아님·없음(알람 61609), 완성 지름 3 mm 밑(알람 61601), D0(알람 61000) — 모두 네 언어로', () => {
    const W = (call: string, d = 'D1'): string[] => warns(run(`G71 G18 G90 G95 T1 ${d} S400 M3 F0.2\nG0 X50 Z100\n${call}\nM30`));
    const cases: [string, string][] = [
      ['CYCLE94(20, 60, "G")', FORM],
      ['CYCLE94(20, 60)', FORM],
      ['CYCLE94(1, 60, "E")', SMALL],
    ];
    for (const [call, w] of cases) expect(W(call), call).toEqual([w]);
    expect(W('CYCLE94(20, 60, "E")', 'D0')).toEqual([D0]);
    for (const [call] of cases) expect(cyc(run(`${head()}${call}\nM30`)), call).toEqual([]);
    const all = [FORM, SMALL, D0, NOTE];
    for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko')) for (const w of all) expect(translate(w, code), `${code}: ${w}`).not.toMatch(/[가-힣]/);
  });

  it('이동 한도: 사이클 도중 한도면 멈추고 한 번 알린 뒤 다음 줄을 읽지 않는다', () => {
    const LIMIT = 4;
    const p = run(`${head()}CYCLE94(20, 60, "E")\nG0 X100\nM30`, { maxMoves: LIMIT });
    expect(p.moves.count).toBeLessThanOrEqual(LIMIT);
    expect(p.warnings.filter((w) => w.includes(`이동이 ${LIMIT}개를 넘어 나머지는 읽지 않음`))).toHaveLength(1);
    expect(moveEnd(p.moves, p.moves.count - 1)[0]).not.toBe(100);
  });
});
