import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { MOVE_FEED, moveEnd, type NcProgram } from '../src/model';
import { ncToScene } from '../src/scene';
import { parseHeidenhain } from '../src/heidenhain';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const last = (p: NcProgram): number[] => moveEnd(p.moves, p.moves.count - 1).map(r3);
const run = (text: string, opts = {}): NcProgram => parseGcode(text, { initialPosition: [0, 0, 0], ...opts });

describe('회전축 A·B·C', () => {
  it('기본은 무시하고 경고(예전과 같음), rotaryAxes 표시', () => {
    const p = run(`G21\nG1 Z10 F100\nG1 A90`);
    expect(p.moves.count).toBe(1);
    expect(p.warnings).toContain('3번 줄: 회전축(A·B·C)은 무시함');
    expect(p.rotaryAxes).toBe(true);
  });

  it('감기: A는 X축 둘레 — 회전만 하는 이동도 공구 끝이 원을 그린다(2도씩)', () => {
    const p = run(`G21\nG1 Z10 F100\nG1 A90`, { rotary: true });
    // Z 이동 1 + 90도/2도 = 45조각
    expect(p.moves.count).toBe(1 + 45);
    expect(last(p)).toEqual([0, -10, 0]);
    for (let i = 1; i < p.moves.count; i++) {
      const e = moveEnd(p.moves, i);
      expect(Math.hypot(e[1], e[2])).toBeCloseTo(10, 9);
      expect(p.moves.line[i]).toBe(2);
    }
    // 시간: 합성 길이(직선 0, 각 90) / F
    let t = 0;
    for (let i = 1; i < p.moves.count; i++) t += p.moves.time[i]!;
    expect(t).toBeCloseTo((90 / 100) * 60, 3);
    expect(p.warnings).toEqual([]);
  });

  it('직선 축과 함께 돌면 나선(원통 감기), 증분 G91, 각을 유지하는 다음 이동도 감긴 채', () => {
    const p = run(`G21\nG1 Z10 F100\nG1 X20 A180\nG91 G1 A-90\nG90 G1 X30`, { rotary: { stepDeg: 10 } });
    // X20 A180: 18조각, 끝 (20, 0, -10)
    expect(r3(moveEnd(p.moves, 18)[0])).toBe(20);
    expect(r3(moveEnd(p.moves, 18)[2])).toBe(-10);
    expect(r3(moveEnd(p.moves, 9)[0])).toBe(10);
    expect(r3(moveEnd(p.moves, 9)[1])).toBe(-10);
    // A-90(증분) → 90도: (20, -10, 0)
    expect(last({ ...p, moves: { ...p.moves, count: 28 } })).toEqual([20, -10, 0]);
    // 각 90도인 채로 X30
    expect(last(p)).toEqual([30, -10, 0]);
  });

  it('C는 Z축 둘레, 축 바꾸기·방향 뒤집기, 원호는 직선 조각으로 감긴다', () => {
    const c = run(`G21\nG1 X10 F100\nG1 C90`, { rotary: { stepDeg: 5 } });
    expect(last(c)).toEqual([0, 10, 0]);
    const r = run(`G21\nG1 X10 F100\nG1 C90`, { rotary: { reverse: true } });
    expect(last(r)).toEqual([0, -10, 0]);
    const b = run(`G21\nG1 Z10 F100\nG1 B90`, { rotary: { B: 'x' } });
    expect(last(b)).toEqual([0, -10, 0]);
    const a = run(`G21\nG1 Z10 F100\nG0 A90\nG2 X10 Y0 I5 J0`, { rotary: true });
    expect(a.arcs.count).toBe(0);
    expect(a.moves.kind[a.moves.count - 1]).toBe(MOVE_FEED);
    // 원호(직선 축 XY) 위 점이 90도 감김: (x, y, 10) → (x, -10, y)
    expect(last(a)).toEqual([10, -10, 0]);
  });

  it('공구 끝점 제어(G43.4) 동안은 감지 않는다', () => {
    const p = run(`G21\nG43.4 H1\nG1 Z10 F100\nG1 X5 A90\nG49`, { rotary: true });
    expect(p.moves.count).toBe(2);
    expect(last(p)).toEqual([5, 0, 10]);
    expect(p.warnings.some((w) => w.includes('공구 끝점 제어'))).toBe(true);
  });

  it('감긴 고정 사이클 구멍과 장면 범위', () => {
    const p = run(`G21\nG0 Z20\nG0 A90\nG81 X0 Y0 Z5 R12 F100\nG80`, { rotary: true });
    expect(p.holes.count).toBe(1);
    // (0,0,12) → (0,-12,0)
    expect([r3(p.holes.top[0]!), r3(p.holes.top[1]!), r3(p.holes.top[2]!)]).toEqual([0, -12, 0]);
    const s = ncToScene(p);
    expect(r3(s.bounds!.min[1])).toBe(-20);
    expect((s.meta as { rotaryAxes: boolean }).rotaryAxes).toBe(true);
  });
});

describe('571차 회전축 감기 — 손셈', () => {
  const W = (dialect: string, b: string, opts = {}): NcProgram =>
    parseGcode(`${dialect === 'fanuc' ? '%\nO1\n' : ''}G21 G90 G17 G94\n${b}\nM30`, { dialect: dialect as never, initialPosition: [0, 0, 10], rotary: true, ...opts });
  const S = (b: string): NcProgram => parseSiemens(makeSource(`G71 G90 G17 G94\n${b}\nM30`), { initialPosition: [0, 0, 10], rotary: true });
  /** 줄마다 마지막 끝점 */
  const at = (p: NcProgram): number[][] => {
    const o: number[][] = [];
    for (let i = 0; i < p.moves.count; i++) if (i === p.moves.count - 1 || p.moves.line[i] !== p.moves.line[i + 1]) o.push(moveEnd(p.moves, i).map(r3));
    return o;
  };
  /** 줄마다 걸린 시간(초) */
  const sec = (p: NcProgram): number[] => {
    const o = new Map<number, number>();
    for (let i = 0; i < p.moves.count; i++) o.set(p.moves.line[i]!, (o.get(p.moves.line[i]!) ?? 0) + p.moves.time[i]!);
    return [...o.values()].map((t) => Math.round(t * 100) / 100);
  };
  const holes = (p: NcProgram): number[][] => Array.from({ length: p.holes.count }, (_, i) => [0, 1, 2].map((a) => r3(p.holes.bottom[i * 3 + a]!)));

  it('G28 A0은 중간점을 거쳐 0도로 — 전에는 앞 각 그대로 감겼다. LinuxCNC G28.1은 그때의 각', () => {
    expect(at(W('fanuc', 'G0 A90.\nG91 G28 A0\nG90 G0 X10.'))).toEqual([[0, -10, 0], [0, 0, 10], [10, 0, 10]]);
    expect(at(W('linuxcnc', 'G0 A90\nG28.1\nG0 A0\nG28 A0\nG0 X10'))).toEqual([[0, -10, 0], [0, 0, 10], [0, -10, 0], [10, -10, 0]]);
  });

  it('G92 A0은 그 자리를 0도로 읽는다 — 720도 뒤 A90은 90도만(전에는 630도를 되감음). G53은 기계 각, G52도', () => {
    const p = W('fanuc', 'G1 A720. F3600\nG92 A0\nG1 A90.\nG53 G0 A0');
    expect(sec(p).slice(0, 2)).toEqual([12, 1.5]);
    expect(at(p).slice(1)).toEqual([[0, -10, 0], [0, 0, 10]]);
    expect(at(W('fanuc', 'G52 A90.\nG0 A0\nG52 A0\nG0 A0'))).toEqual([[0, -10, 0], [0, 0, 10]]);
    expect(at(W('linuxcnc', 'G0 A90\nG92 A0\nG92.2\nG0 A0\nG92.3\nG0 A0'))).toEqual([[0, -10, 0], [0, 0, 10], [0, -10, 0]]);
  });

  it('사이클 중 A만 적은 블록도 구멍, G91 A의 K는 되풀이마다 더 돈다(전에는 하나). LinuxCNC는 전처럼 뚫지 않는다. 감지 않으면 같은 자리에 세 번(584차 — 전에는 하나)', () => {
    const three = [[10, 0, -5], [10, 5, 0], [10, 0, 5]];
    const body = 'G81 X10. Z-5. R2. F100\nA90.\nA180.\nG80';
    expect(holes(W('fanuc', body))).toEqual(three);
    expect(holes(S('F100\nMCALL CYCLE81(10,0,2,-5)\nG0 X10\nA90\nA180\nMCALL'))).toEqual(three);
    expect(holes(W('fanuc', 'G81 X10. Z-5. R2. F100\nG91 A90. K2\nG90 G80'))).toEqual(three);
    expect(holes(W('linuxcnc', body))).toHaveLength(1);
    expect(holes(W('fanuc', body, { rotary: undefined }))).toEqual([[10, 0, -5], [10, 0, -5], [10, 0, -5]]);
  });

  it('LinuxCNC의 F는 X·Y·Z가 움직이면 그 길이만(30 mm F100 = 18초 — 전에는 50으로 30초), 회전만이면 각. Fanuc은 합성', () => {
    const b = 'G1 X30 A40 F100\nG1 A130 F90';
    expect(sec(W('linuxcnc', b))).toEqual([18, 60]);
    expect(sec(W('fanuc', b))[0]).toBe(30);
  });

  it('기울인 평면 G68.2 동안은 감지 않는다 — A30에서 J30 평면의 구멍은 30도(전에는 60도), G69 뒤는 이어진 자리에서', () => {
    const p = W('fanuc', 'G0 A30.\nG68.2 X0 Y0 Z0 I0 J30. K0\nG53.1\nG81 X0 Y0 Z-5. R2. F100\nG80\nG69');
    expect(holes(p)).toEqual([[0, 2.5, -4.33]]);
    // 축을 돌리지 않고 켜고 끄면 자리가 뛰지 않는다: A90의 (0,-10,0) → G69 뒤 X10은 (10,-10,0)
    expect(at(W('fanuc', 'G0 A90.\nG68.2 X0 Y0 Z0 I0 J30. K0\nG69\nG0 X10.'))).toEqual([[0, -10, 0], [10, -10, 0]]);
  });

  it('두 축은 기울기(A·B) 먼저, C 나중 — C 판이 기우는 판 위에 있는 기계. A90 C90의 (10,0,10) = (10,10,0)(전에는 (0,-10,10))', () => {
    expect(at(W('fanuc', 'G0 X10. A90. C90.'))).toEqual([[10, 10, 0]]);
    expect(at(W('fanuc', 'G0 X10. B90. C90.'))).toEqual([[0, 10, -10]]);
  });

  it('공구 끝점 제어를 끄면(G49·TRAFOOF) 공구가 있는 자리에서 잇는다 — 전에는 다른 곳으로 뛰었다. TRAORI 동안은 감지 않는다', () => {
    const p = W('fanuc', 'G0 A90.\nG43.4 H1\nG1 X5. Y0 Z10. F100\nG49\nG0 X10.');
    expect(at(p)).toEqual([[0, -10, 0], [5, 0, 10], [10, 0, 10]]);
    expect(at(S('TRAORI\nG1 X5 A90 F100\nTRAFOOF\nG1 X10'))).toEqual([[5, 0, 10], [10, 0, 10]]);
  });

  it('축 둘레를 도는 급속은 「가장 깊은 절삭보다 아래」가 아니다(전에는 조각마다). 0도의 진짜 경고는 그대로', () => {
    const w = (tail: string): string[] => W('fanuc', `S1000 M3\nG0 Z20.\nG1 Z5. F100\nG0 Z20.\nG0 A180.\nG0 A0${tail}`).warnings.filter((x) => x.includes('가장 깊은 절삭'));
    expect(w('')).toEqual([]);
    expect(w('\nG0 Z-3.')).toEqual(['10번 줄: 급속 이동이 가장 깊은 절삭(Z5)보다 아래로 내려감']);
  });

  it('Sinumerik 회전축의 IC는 지금 각에서, DC 짧은 쪽·ACP + 쪽·ACN - 쪽, AC는 G91에서도 절대(전에는 함수를 버림)', () => {
    const f = 'G1 F100\n';
    expect([at(S(`${f}A90\nA=IC(-45)`))[1], sec(S(`${f}A90\nA=IC(-45)`))[1]]).toEqual([[0, -7.071, 7.071], 27]);
    expect(sec(S(`${f}A=DC(350)`))).toEqual([6]);
    expect(sec(S(`G0 A=DC(350)\n${f}A=ACP(10)`))[1]).toBe(12);
    expect(sec(S(`G0 A10\n${f}A=ACN(300)`))[1]).toBe(42);
    expect(at(S(`G0 A10\n${f}G91 A=AC(30)`))[1]).toEqual([0, -5, 8.66]);
  });

  it('572차: 작업 좌표계의 회전축 원점(G10 L2 P2 A90)은 기준 좌표계와의 차이만큼 돈다(전에는 버려 G54와 같은 각)', () => {
    const set = 'G10 L2 P1 X0 Y0 Z0 A0\nG10 L2 P2 X0 Y0 Z0 A90.\n';
    for (const d of ['fanuc', 'linuxcnc']) expect(at(W(d, `G90 G54\n${set}G0 X10. A0\nG55\nG0 X20. A0\nG54 G0 A0`)), d).toEqual([[10, 0, 10], [20, -10, 0], [20, 0, 10]]);
    // G92 A·G53 A·G28 A와 함께: G53 A90은 G55의 0도, 기준 G54의 원점이 30도면 기계 0도는 -30도
    expect(at(W('fanuc', `G54\n${set}G55 G0 A0\nG92 A10.\nG0 X1. A10.\nG0 X2. A0`))).toEqual([[0, -10, 0], [1, -10, 0], [2, -9.848, 1.736]]);
    expect(at(W('fanuc', 'G54\nG10 L2 P1 X0 Y0 Z0 A30.\nG0 A90.\nG53 G0 A30.\nG0 X1.\nG91 G28 A0\nG90 G0 X2.'))).toEqual([[0, -10, 0], [0, 0, 10], [1, 0, 10], [1, 5, 8.66], [2, 5, 8.66]]);
    // 지금 각이 0이 되게(G10 L20)
    expect(at(W('linuxcnc', 'G54\nG0 A90\nG10 L20 P2 A0\nG55\nG0 A0 X5\nG0 A90'))).toEqual([[0, -10, 0], [5, -10, 0], [5, 0, -10]]);
    // 각을 적지 않은 좌표계는 기준과 같다
    expect(at(W('fanuc', 'G54\nG0 A90.\nG55 G0 X5.'))).toEqual([[0, -10, 0], [5, -10, 0]]);
  });

  it('572차: Sinumerik G74 A1=0은 그 축만 0도로(전에는 「낱말 무시함」과 함께 공구 축을 안전 높이로). 감기를 끄면 알리고 움직이지 않는다', () => {
    const p = S('G0 A90\nG74 A1=0\nG0 X10');
    expect(at(p)).toEqual([[0, -10, 0], [0, 0, 10], [10, 0, 10]]);
    expect(p.warnings).toEqual([]);
    const off = parseSiemens(makeSource('G71 G90 G17\nG74 A1=0\nG0 X10\nM30'), { initialPosition: [0, 0, 10] });
    expect(at(off)).toEqual([[10, 0, 10]]);
    expect(off.warnings).toEqual(["2번 줄: Siemens 낱말 'A1'은(는) 무시함"]);
    // 축 낱말이 없거나 직선 축이 있으면 전처럼 공구 축을 올린다
    expect(at(S('G74\nG0 X10'))[0]![2]).toBeGreaterThan(30);
    expect(at(S('G0 A90\nG74 Z1=0 A1=0\nG0 X10')).slice(-1)[0]![0]).toBe(10);
  });

  it('572차: 감긴 각·기울인 평면의 급속은 같은 자리에서 깎은 것끼리 프로그램 Z로 본다(감긴 자리는 보지 않고, 기운 평면은 화면 Z로 재어 헛경고이던 것)', () => {
    const deep = (p: NcProgram): string[] => p.warnings.filter((x) => x.includes('가장 깊은 절삭'));
    const cut = (tail: string): string[] => deep(W('fanuc', `S1000 M3\nG0 Z20.\nG0 A90.\nG1 Z5. F100\nG0 Z20.\nG0 X10.\n${tail}`));
    expect(cut('G0 Z6.')).toEqual([]);
    expect(cut('G0 Z3.')).toEqual(['10번 줄: 급속 이동이 가장 깊은 절삭(Z5)보다 아래로 내려감']);
    // 더 깊이 깎고 옆으로 빠지는 급속(끝 Z는 같음)도, 다른 각에서 깎지 않은 급속은 아님
    expect(cut('G1 Z4. F100\nG0 Z4. X30.')).toEqual([]);
    expect(cut('G0 Z20.\nG0 A180.\nG0 Z1.')).toEqual([]);
    // 뒤에서 더 깊이 깎으면 앞 급속은 걸리지 않는다
    expect(cut('G0 Z3.\nG1 Z1. F100')).toEqual([]);
    const tilt = (z: string): string[] => deep(W('fanuc', `S1000 M3\nG68.2 X0 Y0 Z0 I0 J90. K0\nG53.1\nG0 X0 Y0 Z20.\nG1 Z-5. F100\nG0 Z20.\nG0 X10. Y-30.\nG0 Z${z}\nG0 Z20.\nG69`, { rotary: undefined }));
    expect(tilt('2.')).toEqual([]);
    expect(tilt('-8.')).toEqual(['11번 줄: 급속 이동이 가장 깊은 절삭(Z-5)보다 아래로 내려감']);
    // Sinumerik 프레임·Heidenhain PLANE도 같은 길
    expect(deep(S('S1000 M3\nROT X90\nG0 X0 Y0 Z20\nG1 Z-5 F100\nG0 Z20\nG0 X10 Y-30\nG0 Z-6'))).toEqual(['8번 줄: 급속 이동이 가장 깊은 절삭(Z-5)보다 아래로 내려감']);
    const plane = (z: number): string[] => deep(parseHeidenhain(`0 BEGIN PGM S MM\n1 TOOL CALL 1 Z S1000 F100\n2 CYCL DEF 7.0\n3 CYCL DEF 7.1 Z+7\n4 PLANE SPATIAL SPA+90 SPB+0 SPC+0 STAY\n5 L X+0 Y+0 Z+20 FMAX M3\n6 L Z-5\n7 L Z+20 FMAX\n8 L X+10 Y-30 FMAX\n9 L Z${z} FMAX\n10 END PGM S MM`));
    expect(plane(-4)).toEqual([]);
    expect(plane(-6)).toEqual(['10번 줄: 급속 이동이 가장 깊은 절삭(Z-5)보다 아래로 내려감']);
  });

  it('573차: LinuxCNC 번호 변수 — 지금 자리 #5420~#5425, 작업 좌표계의 회전축 원점 #5224(G55 #5244), G92의 #5214', () => {
    const at = (b: string, opts = {}): number[] => last(parseGcode(`G21 G90 G17 G94\n${b}\nM2`, { dialect: 'linuxcnc', initialPosition: [0, 0, 10], rotary: true, ...opts }));
    // 적어 둔 Z로 돌아감(전에는 빈 값이라 제자리)
    expect(at('G0 X5 Z20\n#1=#5422\nG0 Z3\nG0 Z#1', { rotary: undefined })).toEqual([5, 0, 20]);
    expect(at('G0 A90\nG0 X#5423')).toEqual([90, -10, 0]);
    expect(at('G10 L2 P2 A90\nG0 Z10\nG0 X#5244')).toEqual([90, 0, 10]);
    expect(at('G10 L2 P2 A30\nG0 Z10\n#5244=[#5244+60]\nG55\nG0 A0')).toEqual([0, -10, 0]);
    expect(at('G0 A90\nG92 A0\nG0 X#5214 A0')).toEqual([90, -10, 0]);
    // 감지 않으면 회전축 원점은 전처럼 보통 변수
    expect(at('#5244=7\nG0 X#5244', { rotary: undefined })).toEqual([7, 0, 10]);
  });

  it('574차: LinuxCNC 좌표계 회전 변수 #5230(G55 #5250) — 쓰면 그 좌표계의 G10 L2 R과 같고, 읽으면 그 각', () => {
    const at = (b: string, dialect: 'linuxcnc' | 'fanuc' = 'linuxcnc'): number[] => last(parseGcode(`G21 G90 G17 G94\n${b}\nM2`, { dialect, initialPosition: [0, 0, 10] }));
    expect(at('G10 L2 P1 R90\nG0 X10')).toEqual([0, 10, 10]);
    expect(at('#5230=90\nG0 X10')).toEqual([0, 10, 10]);
    expect(at('#5230=60\n#5230=[#5230+30]\nG0 X10')).toEqual([0, 10, 10]);
    // 고르지 않은 좌표계에 적으면 고른 뒤부터
    expect(at('#5250=90\nG0 X5\nG55\nG0 X10 Y0')).toEqual([0, 10, 10]);
    expect(at('G10 L2 P2 R30\nG0 X#5250')).toEqual([30, 0, 10]);
    // 적지 않은 좌표계는 0, 다른 방언은 전처럼 보통 변수
    expect(at('G0 X3\nG0 X#5270')).toEqual([0, 0, 10]);
    expect(at('#5230=90\nG0 X10', 'fanuc')).toEqual([10, 0, 10]);
  });
});
