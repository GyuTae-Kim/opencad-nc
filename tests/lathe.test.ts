import { describe, expect, it } from 'vitest';
import { detectLathe, parseGcode } from '../src/gcode';
import { MOVE_ARC, MOVE_FEED, MOVE_RAPID, moveEnd, type NcProgram } from '../src/model';
import { ncToScene } from '../src/scene';
import { ncSampleProgram } from '../src/view/sample';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
/** 이동 끝점 (X, Z) */
const xz = (p: NcProgram): number[][] => {
  const out: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) {
    const e = moveEnd(p.moves, i);
    out.push([r3(e[0]), r3(e[2])]);
  }
  return out;
};
const lathe = (text: string, opts = {}): NcProgram => parseGcode(text, { initialPosition: [50, 0, 50], lathe: true, ...opts });

describe('선반 모드', () => {
  it('559차: 주석의 공구 번호 T0101도 공구 1(보정 1) — 이름은 T1에 붙고 쓰이지 않은 T101이 공구 표에 생기지 않는다(밀링의 T101은 그대로 101)', () => {
    const src = '(T0101 - OD ROUGHING CNMG)\n(T0303 - THREADING)\nG21 G18\nT0101\nG0 X40 Z2\nG1 Z-20 F0.2\nT0303\nG0 X30 Z2\nG1 Z-5\nM30';
    const list = (p: NcProgram): unknown[] => p.tools.map((t) => [t.number, t.name, t.moveCount > 0]);
    expect(list(lathe(src))).toEqual([
      [1, 'OD ROUGHING CNMG', true],
      [3, 'THREADING', true],
    ]);
    expect(list(parseGcode('(T101 - FLAT END MILL)\nG21 G90\nT101 M6\nG0 X0 Y0 Z5\nG1 Z-1 F100\nM30'))).toEqual([[101, 'FLAT END MILL', true]]);
  });

  it('Fanuc: X는 지름(반지름으로 그림), U·W 증분, G18 원호(I·K), T0101 = 공구 1, Y는 0', () => {
    const p = lathe(`O0001
G21 G18 G99
T0101
G0 X40 Z2
G1 Z-20 F0.2
U10 W-5
G2 X60 Z-35 R10
G0 X100 Z50
M30`);
    expect(p.lathe).toBe(true);
    expect(xz(p)).toEqual([
      [20, 2],
      [20, -20],
      [25, -25],
      [30, -35],
      [50, 50],
    ]);
    expect(p.moves.kind[3]).toBe(MOVE_ARC);
    expect(p.arcs.plane[p.moves.arc[3]!]).toBe(1);
    expect(p.tools.map((t) => t.number)).toEqual([1]);
    for (let i = 0; i < p.moves.count; i++) expect(moveEnd(p.moves, i)[1]).toBe(0);
    expect(p.warnings).toEqual([]);
  });

  it('LinuxCNC: 기본 반지름(G8), G7이면 지름, G33은 이송 직선', () => {
    const p = lathe(`G18 G21
G0 X10 Z2
G7
G1 X40 F100
G8
G1 X10
G33 Z-20 K1.5`, { dialect: 'linuxcnc' });
    expect(xz(p)).toEqual([
      [10, 2],
      [20, 2],
      [10, 2],
      [10, -20],
    ]);
    expect(p.moves.kind[3]).toBe(MOVE_FEED);
  });

  it('G90 바깥지름 단순 사이클(모달 반복)·G94 단면 사이클은 시작점으로 돌아온다', () => {
    const p = lathe(`G21
G0 X50 Z2
G90 X40 Z-20 F0.2
X35
G0 X50 Z2
G94 X20 Z-2 F0.2`);
    expect(xz(p).slice(1, 9)).toEqual([
      [20, 2],
      [20, -20],
      [25, -20],
      [25, 2],
      [17.5, 2],
      [17.5, -20],
      [25, -20],
      [25, 2],
    ]);
    expect(xz(p).slice(9)).toEqual([
      [25, -2],
      [10, -2],
      [10, 2],
      [25, 2],
    ]);
    expect(p.moves.kind[1]).toBe(MOVE_RAPID);
    expect(p.moves.kind[2]).toBe(MOVE_FEED);
  });

  it('G71 거친 깎기 → 윤곽 블록 건너뛰기 → G70 다듬질(윤곽 줄에 이어짐)', () => {
    const src = `G21
G0 X50 Z2
G71 U2 R0.5
G71 P10 Q40 U0 W0 F0.25
N10 G0 X20
N20 G1 Z-10
N30 X40 Z-20
N40 X50
G70 P10 Q40
G0 X100 Z50
M30`;
    const p = lathe(src);
    const L71 = 3;
    const rough: number[] = [];
    for (let i = 0; i < p.moves.count; i++) if (p.moves.line[i] === L71) rough.push(i);
    // 7단(X 반지름 23, 21, …, 11) × 4이동 + 다듬질 윤곽(4) + 돌아오기(윤곽 끝 X가 시작 X와 같아 Z만 1)
    expect(rough.length).toBe(7 * 4 + 4 + 1);
    const ends71 = rough.map((i) => [r3(moveEnd(p.moves, i)[0]), r3(moveEnd(p.moves, i)[2])]);
    expect(ends71.slice(0, 4)).toEqual([
      [23, 2],
      [23, -20],
      [23.5, -19.5],
      [23.5, 2],
    ]);
    // X 반지름 15 단은 윤곽 사선(10,-10)-(20,-20)과 Z -15에서 만난다
    expect(ends71.slice(16, 18)).toEqual([
      [15, 2],
      [15, -15],
    ]);
    // 윤곽 블록(4~7번 줄)의 이동은 G70이 한 번 실행한 것뿐
    const profMoves = Array.from(p.moves.line).filter((l) => l >= 4 && l <= 7);
    expect(profMoves).toEqual([4, 5, 6, 7]);
    // G70 뒤 시작점(25, 2)으로 돌아오고 다음 블록
    const tail = xz(p).slice(-3);
    expect(tail).toEqual([
      [25, -20],
      [25, 2],
      [50, 50],
    ]);
    expect(p.warnings).toEqual([]);
  });

  it('G72 단면 거친 깎기·G73 형상 반복(나눔 수만큼 윤곽)', () => {
    const p72 = lathe(`G21
G0 X50 Z2
G72 W2 R0.5
G72 P10 Q30 U0 W0 F0.2
N10 G0 Z-6
N20 G1 X20
N30 Z2`);
    const l72 = Array.from(p72.moves.line).filter((l) => l === 3).length;
    // Z 단 0, -2, -4 (3단 × 4) + 윤곽 3 + 돌아오기 1(Z는 이미 시작 높이)
    expect(l72).toBe(3 * 4 + 3 + 1);
    const p73 = lathe(`G21
G0 X50 Z2
G73 U4 W0 R3
G73 P10 Q20 U0 W0 F0.2
N10 G0 X20
N20 G1 Z-10`);
    const l73 = Array.from(p73.moves.line).filter((l) => l === 3).length;
    expect(l73).toBe(3 * (2 + 2));
  });

  it('G96 주속 일정: 반지름에서 회전수를 구해 회전당 이송 시간을 낸다(G50 S 최고 회전수)', () => {
    const p = lathe(`G21
G50 S2000
G96 S200 M3
G99
G0 X40 Z0
G1 Z-100 F0.2`);
    const rpm = (1000 * 200) / (2 * Math.PI * 20);
    expect(p.moves.time[1]!).toBeCloseTo((100 / (0.2 * rpm)) * 60, 1);
    const q = lathe(`G21
G50 S1000
G96 S200 M3
G0 X10 Z0
G1 Z-10 F0.2`);
    // 반지름 5에서 6366rpm → 1000rpm으로 자름
    expect(q.moves.time[1]!).toBeCloseTo((10 / (0.2 * 1000)) * 60, 3);
  });

  it('G74 정면 쪼아 드릴·G76 나사(여러 번)·G83 정면 드릴(Z 방향)', () => {
    const p = lathe(`G21
G0 X0 Z5
G74 R1
G74 Z-20 Q8000 F0.1`);
    const zs = xz(p)
      .slice(1)
      .map((e) => e[1]);
    // 8씩 쪼고 1 물러남, 바닥 뒤 시작 Z로(길이 0인 이동은 넣지 않음)
    expect(zs).toEqual([-3, -2, -11, -10, -19, -18, -20, 5]);
    const t = lathe(`G21
G0 X30 Z5
G76 P020060 Q100 R0.05
G76 X26 Z-20 P1000 Q300 F1.5`);
    const passes = Array.from(t.moves.line).filter((l) => l === 3).length / 4;
    expect(passes).toBeGreaterThan(3);
    const d = lathe(`G21
G0 X0 Z5
G83 X0 Z-15 R2 Q5 F0.1
G80`);
    expect(d.holes.count).toBe(1);
    expect([r3(d.holes.bottom[0]!), r3(d.holes.bottom[2]!)]).toEqual([0, -15]);
  });

  it('판별: 선반 글은 자동으로, 밀링으로 읽으면 안내 경고, 예제(밀링)는 아님', () => {
    const turn = `O1000 (LATHE PART)
G21 G99
T0101
G96 S180 M3
G0 X52 Z2
G71 U1.5 R0.5
G71 P10 Q20 U0.4 W0.1 F0.25
N10 G0 X30
N20 G1 Z-30
M30`;
    expect(detectLathe(turn)).toBe(true);
    expect(detectLathe(ncSampleProgram())).toBe(false);
    const mill = parseGcode(turn);
    expect(mill.lathe).toBeUndefined();
    expect(mill.warnings.some((w) => w.includes('선반 프로그램으로 보임'))).toBe(true);
    expect(parseGcode(turn, { lathe: 'auto' }).lathe).toBe(true);
    expect(parseGcode(ncSampleProgram()).warnings.some((w) => w.includes('선반'))).toBe(false);
  });

  it('장면: 회전축(Z) 점선과 meta.lathe', () => {
    const p = lathe(`G21\nG0 X40 Z2\nG1 Z-20 F0.2`);
    const s = ncToScene(p);
    expect(s.lines.find((l) => l.id === 'lathe-axis')?.group).toBe('회전축');
    expect((s.meta as { lathe: boolean }).lathe).toBe(true);
    expect(ncToScene(parseGcode('G1 X1 F1')).lines.some((l) => l.id === 'lathe-axis')).toBe(false);
  });
});

describe('Fanuc 선반 드릴 사이클의 R·Q·P와 측면 G87·G88(565차)', () => {
  const mv = (cyc: string, opts = {}, at = 'G0 X0 Z5'): string => {
    const p = lathe(`G21 G18 G98\nG97 S1000 M3\n${at}\n${cyc} F100\nG80`, opts);
    const e = xz(p);
    const side = at !== 'G0 X0 Z5';
    return [...e.map((v, i) => `${'급절호드'[p.moves.kind[i]!]}${v[side ? 0 : 1]}`).slice(1), `휴지${r3(p.stats.dwellTime)}`].join(' ');
  };

  it('정면 G83: 바닥 쪽 R은 처음 높이에서 잰 증분, 소수점 없는 Q8000은 8 mm, P는 바닥 휴지 — 전에는 Z-3까지 급속으로 파고들고 쪼기·휴지가 없었다', () => {
    const want = '급2 드-6 급2 급-5.5 드-14 급2 급-13.5 드-20 급5 휴지0.5';
    expect(mv('G83 Z-20. R-3. Q8000 P500')).toBe(want);
    // 절대로 적은 R(처음 높이에서 멀어지는 쪽이라 증분일 수 없음)과 소수점 있는 Q는 전과 같은 자리
    expect(mv('G83 Z-20. R2. Q8. P500')).toBe(want);
    // Haas 선반의 R은 절대 좌표 그대로
    expect(mv('G83 Z-20. R-3. Q8.', { dialect: 'haas' })).toMatch(/^급-3 /);
  });

  it('측면 G87은 G83처럼 쪼고 G88은 G84처럼 이송으로 나온다 — 전에는 밀링의 수동 복귀 보링으로 읽어 R-5가 회전축을 넘고 탭이 급속으로 빠졌다', () => {
    const at = 'G0 X60. Z-10.';
    expect(mv('G87 X40. R-5. Q3000 P500', {}, at)).toBe('급25 드22 급25 급22.5 드20 급30 휴지0.5');
    expect(mv('G88 X40. R-5.', {}, at)).toBe('급25 드20 절25 급30 휴지0');
    const by = (dialect: string): string => lathe(`G21 G18 G98\nG97 S1000 M3\n${at}\nG87 X40. R50. F100\nG80`, { dialect }).warnings.join();
    expect(by('fanuc')).not.toContain('수동 복귀');
    // 전에 알리던 진짜: Haas 선반의 G87은 수동 복귀
    expect(by('haas')).toContain('G87 사이클(수동 복귀)');
  });
});

describe('선반 나사·황삭 사이클의 값(566차 — 손셈)', () => {
  /** 이동마다 「급·절」과 X(지름) 또는 X,Z */
  const mv = (p: NcProgram, line: number): string[] => xz(p).flatMap((v, i) => (p.moves.line[i] === line - 1 ? [`${'급절호드'[p.moves.kind[i]!]}${v[0]},${v[1]}`] : []));
  /** 사이클 줄에서 깎는 이동이 닿은 깊이(산에서, mm) */
  const depth = (p: NcProgram, line: number, crest: number): number[] => mv(p, line).filter((t) => t[0] === '절').map((t) => r3(Math.abs(crest - Number(t.slice(1).split(',')[0]))));
  const two = (first: string, second: string): NcProgram => lathe(`O1\nG21 G97 G99 S500 M3\nT0101\nG0 X24. Z4.\n${first}\n${second}\nM30`);

  it('두 블록 G76: 거친 절입은 나사 높이 − 여유까지, 절입의 하한이 Q, 그 뒤 나사 높이에서 다듬질 m번 — 전에는 나사 높이까지 거칠게 16번', () => {
    // 산 반지름 10, 골 8(높이 2), 첫 절입 0.5, 하한 0.1, 여유 0.05: 0.5√n을 여섯 번 뒤 0.1씩, 1.95에서 멈추고 2.0을 두 번
    const p = two('G76 P020060 Q100 R0.05', 'G76 X16. Z-20. P2000 Q500 F2.');
    expect(depth(p, 6, 10)).toEqual([0.5, 0.707, 0.866, 1, 1.118, 1.225, 1.325, 1.425, 1.525, 1.625, 1.725, 1.825, 1.925, 1.95, 2, 2]);
    // 여유 0이면 마지막 거친 절입이 첫 다듬질(전과 같은 끝), 여유가 나사 높이보다 크면 다듬질만
    expect(depth(two('G76 P020060 Q100 R0', 'G76 X16. Z-20. P2000 Q500 F2.'), 6, 10).slice(-3)).toEqual([1.925, 2, 2]);
    expect(depth(two('G76 P020060 Q100 R3.', 'G76 X16. Z-20. P2000 Q500 F2.'), 6, 10)).toEqual([2, 2]);
  });

  it('두 블록 G76의 P 가운데 두 자리: 끝 Z 앞 0.1 × 리드 × rr에서 나사를 깎으며 물러나 끝 Z에서 끝난다 — 전에는 읽지 않아 끝까지 골 깊이', () => {
    const p = two('G76 P011060 Q100 R0', 'G76 X17. Z-20. P1500 Q1500 F2.');
    expect(mv(p, 6)).toEqual(['급8.5,3.134', '절8.5,-18', '절10.5,-20', '급12,-20', '급12,4']);
    // 나사 이송 그대로(리드 2 × 500rpm = 1000 mm/분): 21.134 mm + 2.828 mm(568차: 60° 공구라 깊이 1.5에서 시작 Z가 1.5 × tan 30°만큼 들어감)
    expect(p.moves.time[2]! + p.moves.time[3]!).toBeCloseTo(((22 - 1.5 * Math.tan(Math.PI / 6) + 2 * Math.SQRT2) / 1000) * 60, 2);
    // 안나사 테이퍼: 물러나는 쪽이 반대이고 구동선(시작 X)을 넘지 않는다
    const inner = lathe('O1\nG21 G97 G99 S500 M3\nT0101\nG0 X18. Z4.\nG76 P010560 Q100 R0\nG76 X20. Z-20. R-1. P1000 Q1000 F2.\nM30');
    expect(mv(inner, 6)).toEqual(['급9.024,3.423', '절9.958,-19', '절9,-20', '급9,4']);
  });

  it('두 블록 G76의 P 끝 두 자리(공구 끝 각): 깊이 d의 절입은 시작 Z에서 d × tan(각/2)만큼 들어가 시작한다 — 전에는 각을 버려 모두 같은 Z(568차)', () => {
    /** 첫·둘째·마지막 절입의 시작 */
    const starts = (first: string, second = 'G76 X16. Z-20. P2000 Q500 F2.'): string[] => {
      const m = mv(two(first, second), 6);
      const at = m.flatMap((t, i) => (t[0] === '절' && m[i - 1]![0] === '급' ? [m[i - 1]!] : []));
      return [at[0]!, at[1]!, at[at.length - 1]!];
    };
    expect(starts('G76 P010000 Q100 R0')).toEqual(['급9.5,4', '급9.293,4', '급8,4']);
    expect(starts('G76 P010029 Q100 R0')).toEqual(['급9.5,3.871', '급9.293,3.817', '급8,3.483']);
    expect(starts('G76 P010030 Q100 R0')).toEqual(['급9.5,3.866', '급9.293,3.811', '급8,3.464']);
    expect(starts('G76 P010055 Q100 R0')).toEqual(['급9.5,3.74', '급9.293,3.632', '급8,2.959']);
    expect(starts('G76 P010060 Q100 R0')).toEqual(['급9.5,3.711', '급9.293,3.592', '급8,2.845']);
    expect(starts('G76 P010080 Q100 R0')).toEqual(['급9.5,3.58', '급9.293,3.407', '급8,2.322']);
    // 테이퍼(시작 반지름이 1 작음)면 시작 X도 같은 빗면 위: 8 − 1 × (1 − 1.155 / 24)
    expect(starts('G76 P010060 Q100 R0', 'G76 X16. Z-20. R-1. P2000 Q500 F2.')[2]).toBe('급7.048,2.845');
  });

  it('소수점 없는 R·U는 P·Q처럼 최소 입력 단위: G76 R50 = 0.05, G74·G75·G71의 R500 = 0.5 — 전에는 50 mm·500 mm로 읽어 거친 절입이 사라지고 수백 mm를 물러났다(568차 검토)', () => {
    const same = (a: string, b: string, at = 'X24. Z4.'): void => {
      const [p, q] = [a, b].map((t) => lathe(`O1\nG21 G97 G99 S500 M3\nT0101\nG0 ${at}\n${t}\nM30`)) as [NcProgram, NcProgram];
      expect(p.moves.count, a).toBeGreaterThan(5);
      expect([a, xz(p)]).toEqual([a, xz(q)]);
    };
    const t2 = 'G76 X16. Z-20. P2000 Q500 F2.';
    expect(depth(two('G76 P020060 Q100 R50', t2), 6, 10)).toEqual(depth(two('G76 P020060 Q100 R0.05', t2), 6, 10));
    expect(depth(two('G76 P020060 Q100 R50', t2), 6, 10).length).toBe(16);
    same(`G76 P010060 Q100 R0\n${t2.replace('P2000', 'R-1000 P2000')}`, `G76 P010060 Q100 R0\n${t2.replace('P2000', 'R-1. P2000')}`);
    same('G74 R1000\nG74 Z-20. Q8000 F0.1', 'G74 R1.\nG74 Z-20. Q8000 F0.1', 'X0 Z2.');
    same('G75 R500\nG75 X10. Z-4. P2000 Q3000 R200 F0.1', 'G75 R0.5\nG75 X10. Z-4. P2000 Q3000 R0.2 F0.1');
    const n = 'G71 P1 Q2 U0.5 W0.1 F0.2\nN1 G0 X10.\nG1 Z-10.\nN2 X24.';
    same(`G71 U2000 R500\n${n}`, `G71 U2. R0.5\n${n}`);
    // 100보다 작은 정수는 전처럼 mm(전자계산기 꼴 입력)
    same(`G71 U2 R1\n${n}`, `G71 U2. R1.\n${n}`);
  });

  it('G71·G72 I형: 첫 층은 시작점에서 다듬질 여유만큼 옮긴 자리에서 재고, 절입은 ns 블록이 G0이면 급속·G1이면 이송 — 전에는 시작점에서 재고 늘 급속', () => {
    const g71 = (ns: string): string[] => mv(lathe(`O1\nG21 G97 G99 S500 M3\nT0101\nG0 X42. Z2.\nG71 U4. R0.5\nG71 P1 Q2 U0.4 W0.1 F0.2\nN1 ${ns} X20.\nG1 Z-20.\nN2 X42.\nM30`), 6);
    // Ø42 + 0.4 → 42.4에서 8씩: Ø34.4·Ø26.4, 그 뒤 윤곽 Ø20.4
    expect(g71('G0').slice(0, 6)).toEqual(['급21.2,2.1', '급17.2,2.1', '절17.2,-19.9', '절17.7,-19.4', '급17.7,2.1', '급13.2,2.1']);
    expect(g71('G1').slice(0, 6)).toEqual(['급21.2,2.1', '절17.2,2.1', '절17.2,-19.9', '절17.7,-19.4', '급17.7,2.1', '절13.2,2.1']);
    const g72 = mv(lathe('O1\nG21 G97 G99 S500 M3\nT0101\nG0 X42. Z2.\nG72 W3. R0.5\nG72 P1 Q2 U0.4 W0.1 F0.2\nN1 G0 Z-10.\nG1 X20.\nN2 Z2.\nM30'), 6);
    expect(g72.slice(0, 3)).toEqual(['급21.2,2.1', '급21.2,-0.9', '절10.2,-0.9']);
    // II형(윤곽 첫 블록에 X·Z 둘 다)도 같은 점에서 잰다 — 층이 I형과 같은 X17.2·13.2
    const levels = (ns: string): string[] => mv(lathe(`O1\nG21 G97 G99 S500 M3\nT0101\nG0 X42. Z2.\nG71 U4. R0.5\nG71 P1 Q2 U0.4 W0. F0.2\nN1 ${ns}\nG1 Z-20.\nN2 X42.\nM30`), 6).filter((t) => /^급1[37]\.2,2$/.test(t));
    expect(levels('G0 X20. W0.')).toEqual(['급17.2,2', '급13.2,2']);
    expect(levels('G0 X20.')).toEqual(['급17.2,2', '급13.2,2']);
    // 여유가 없으면 전과 같은 이동
    const plain = mv(lathe('O1\nG21 G97 G99 S500 M3\nT0101\nG0 X42. Z2.\nG71 U4. R0.5\nG71 P1 Q2 F0.2\nN1 G0 X20.\nG1 Z-20.\nN2 X42.\nM30'), 6);
    expect(plain.slice(0, 2)).toEqual(['급17,2', '절17,-20']);
  });

  it('한 블록 G73: D는 패스 수, I·K는 첫 패스에서 마지막 패스까지의 X(반지름)·Z — 전에는 셋 다 말없이 버려 한 번만', () => {
    const g = (w: string): string[] => mv(lathe(`(HAAS)\nG21 G97 G99 S500 M3\nT0101\nG0 X60. Z5.\nG73 P1 Q2 U0.4 W0.1 ${w} F0.2\nN1 G0 X20.\nG1 Z-20.\nN2 X40.\nM30`, { dialect: 'haas' }), 5).filter((_, i) => i % 5 === 0);
    expect(g('I4. K2. D3')).toEqual(['급14.2,7.1', '급12.2,6.1', '급10.2,5.1']);
    expect(g('')).toEqual(['급10.2,5.1']);
  });

  it('Haas 선반의 E는 F와 같은 이송: G92 … E.0625는 나사, G76 … E도 리드 — 전에는 나사 대신 좌표 설정으로 읽어 뒤 좌표가 밀리고 시간 0', () => {
    const h = (g: string, dialect = 'haas'): NcProgram => lathe(`(HAAS)\nG20 G97 G99 S500 M3\nT0101\nG0 X1.1 Z.2\n${g}\nG0 X2.\nM30`, { dialect });
    const p = h('G92 X.95 Z-1. E.0625');
    expect(mv(p, 5)).toEqual(['급0.475,0.2', '절0.475,-1', '급0.55,-1', '급0.55,0.2']);
    expect(mv(p, 6)).toEqual(['급1,0.2']);
    // 1.2 inch ÷ (0.0625 × 500rpm)
    expect(p.moves.time[2]).toBeCloseTo((1.2 / 31.25) * 60, 6);
    for (const g of ['G92 X.95 Z-1. ', 'G76 X.95 Z-1. K.04 D.02 ', 'G32 X.95 Z-1. ']) expect([g, h(`${g}E.05`).stats.time]).toEqual([g, h(`${g}F.05`).stats.time]);
    // F가 함께 있으면 F, 다른 방언의 E는 그대로 읽지 않는다
    expect(h('G92 X.95 Z-1. F.05 E.1').stats.time).toBe(h('G92 X.95 Z-1. F.05').stats.time);
    expect(mv(h('G92 X.95 Z-1. E.0625', 'fanuc'), 5)).toEqual([]);
  });

  it('Haas 선반이라도 매크로 인수의 E(#8)와 G187의 E(모서리 둥글기 한도)는 이송이 아니다', () => {
    const h = (body: string): NcProgram => lathe(`(HAAS)\nG21 G97 G99 S500 M3\nT0101\nG0 X50. Z5.\n${body}\nM30\nO9001\nG1 X[#8+10.] Z-1. F0.3\nM99`, { dialect: 'haas' });
    // #8 = 12 → X22(반지름 11). 이송으로 옮기면 #8이 비어 X10이 된다
    expect(xz(h('G65 P9001 E12.'))[1]).toEqual([11, -1]);
    expect(xz(h('G66 P9001 E12.\nG0 X60.\nG67')).slice(-1)).toEqual([[11, -1]]);
    const t = (body: string): number => h(body).stats.time;
    expect(t('G1 Z0. F0.2\nG187 P1 E0.01\nG1 Z-10.')).toBe(t('G1 Z0. F0.2\nG1 Z-10.'));
  });

  it('G76 A(공구 끝 각)는 회전축이 아니다 — 다른 블록의 A와 B·C는 전처럼 알림', () => {
    const rot = (g: string): number => lathe(`(HAAS)\nG20 G97 G99 S500 M3\nT0101\nG0 X1.1 Z.2\n${g}\nM30`, { dialect: 'haas' }).warnings.filter((w) => w.includes('회전축(A·B·C)은 무시함')).length;
    expect(rot('G76 X.95 Z-1. K.04 D.02 A60 F.05')).toBe(0);
    for (const g of ['G1 X.95 A60. F.01', 'G76 X.95 Z-1. K.04 D.02 C90. F.05', 'G76 X.95 Z-1. K.04 D.02 F.05\nG0 A30.', 'G92 X.95 Z-1. A5. F.05']) expect([g, rot(g)]).toEqual([g, 1]);
  });
});

describe('홈 사이클 G74·G75(567차)', () => {
  const kinds = '급절호드';
  /** 사이클 줄의 이동(X는 반지름) */
  const cyc = (g: string, at = 'X42. Z-10.', dialect = 'haas'): string => {
    const p = lathe(`(HAAS)\nG21 G97 G99 S500 M3\nT0101\nG0 ${at}\n${g}\nM30`, { dialect });
    const line = 4 + g.split('\n').length - 1;
    return xz(p).map(([x, z], i) => `${kinds[p.moves.kind[i]!]}${x},${z}`).filter((_, i) => p.moves.line[i] === line).join(' ');
  };

  it('한 블록 꼴의 I(X 쪽)·K(Z 쪽)는 두 블록 꼴의 P·Q — 전에는 말없이 버려 끝 자리 한 곳만 한 번에 깎음', () => {
    const two = cyc('G75 R0.5\nG75 X30. Z-16. P3000 Q3000 F0.1');
    expect(two).toBe('절18,-10 급18.5,-10 절15,-10 급21,-10 급21,-13 절18,-13 급18.5,-13 절15,-13 급21,-13 급21,-16 절18,-16 급18.5,-16 절15,-16 급21,-16 급21,-10');
    for (const d of ['haas', 'fanuc']) for (const g of ['G75 X30. Z-16. I3. K3. F0.1', 'G75 U-12. W-6. I3000 K3000 F0.1']) expect([d, g, cyc(g, undefined, d)]).toEqual([d, g, two]);
    expect(cyc('G74 X30. Z-6. I2.5 K3. F0.1', 'X40. Z2.')).toBe(cyc('G74 R0.5\nG74 X30. Z-6. P2500 Q3000 F0.1', 'X40. Z2.'));
    // Z만: 정면 쪼아 드릴, X만: 자르기
    expect(cyc('G74 Z-20. K8. F0.1', 'X0 Z5.')).toBe('절0,-3 급0,-2.5 절0,-11 급0,-10.5 절0,-19 급0,-18.5 절0,-20 급0,5');
    expect(cyc('G75 X0 I10. F0.1', 'X42. Z-30.')).toBe('절11,-30 급11.5,-30 절1,-30 급1.5,-30 절0,-30 급21,-30');
  });

  it('둘째 블록 R·한 블록 D는 바닥에서 옮겨 가는 쪽의 반대로 비키는 양 — 비킨 채 처음 높이로. 전에는 버림', () => {
    const want = '절18,-10 급18,-9.8 급21,-9.8 급21,-13 절18,-13 급18,-12.8 급21,-12.8 급21,-10';
    expect(cyc('G75 R0.5\nG75 X36. Z-13. P3000 Q3000 R0.2 F0.1')).toBe(want);
    expect(cyc('G75 X36. Z-13. I3. K3. D0.2 F0.1')).toBe(want);
    // Z + 쪽으로 옮기면 − 쪽으로, 옮기지 않으면(Z 없음) − 쪽으로, G74는 X(반지름)로
    expect(cyc('G75 R0.5\nG75 X36. Z-7. P3000 Q3000 R0.2 F0.1')).toContain('절18,-7 급18,-7.2 급21,-7.2');
    expect(cyc('G75 R0.5\nG75 X36. P3000 R0.2 F0.1')).toBe('절18,-10 급18,-10.2 급21,-10.2 급21,-10');
    expect(cyc('G74 R0.5\nG74 X30. Z-1. P5000 Q3000 R0.3 F0.1', 'X40. Z2.')).toBe('절20,-1 급20.3,-1 급20.3,2 급15,2 절15,-1 급15.3,-1 급15.3,2 급20,2');
  });
});
