/**
 * 579차 회전축 각만 적은 5축 프로그램(G43.4·G234·TRAORI·M128)의 공구 방향 — 기계 구조를 고르면 기울인다. 답은 손셈과, 테이블을 실제로 돌려 보는 따로 쓴 셈.
 * 전에는 기계 구조를 모른다며 늘 똑바로 세워 그렸다(고르지 않으면 지금도 같다)
 */
import { describe, expect, it } from 'vitest';
import { moveState, toolMarker } from '../src/app/doc-late';
import { parseForView } from '../src/app/payload';
import type { NcPayload } from '../src/app/protocol';
import { defaultSettings, parseSettings, settingsNeedReparse, settingsOpenOptions } from '../src/app/settings';
import { loadNcFile } from '../src/index';
import { faceMoves } from '../src/sim/face';
import { simBlocker } from '../src/sim/setup';
import { dirAt, kinDir, kinOf, tiltOf, tiltedCuts } from '../src/tooldir';

const view = (name: string, text: string, axes5?: string): NcPayload => parseForView(name, new TextEncoder().encode(text), axes5 ? { machine: { axes5 } } : {}).nc!;
const FAN = (...l: string[]): string => ['%', 'O1', 'G21 G17 G90 G54', 'T1 M6', 'S5000 M3', 'G0 X0 Y0 Z0', ...l, 'M30', '%'].join('\n');
const fanuc = (axes5: string | undefined, ...l: string[]): NcPayload => view('a.nc', FAN(...l), axes5);
const sinu = (axes5: string | undefined, ...l: string[]): NcPayload => view('a.mpf', ['G17 G90 G71', 'T1 D1 M6', 'S5000 M3', 'G0 X0 Y0 Z0', ...l, 'M30'].join('\n'), axes5);
const heid = (axes5: string | undefined, ...l: string[]): NcPayload => view('a.h', ['0 BEGIN PGM A MM', '1 TOOL CALL 1 Z S1000', '2 L X+0 Y+0 Z+0 R0 FMAX M3', ...l, '99 END PGM A MM'].join('\n'), axes5);
/** 끝점의 X가 x인 첫 이동 */
const to = (nc: NcPayload, x: number): number => {
  for (let i = 0; i < nc.moves.count; i++) if (Math.abs(nc.moves.points[i * 3 + 3]! - x) < 1e-6) return i;
  throw new Error(`이동 없음 ${x}`);
};
const r4 = (...v: number[]): number[] => v.map((x) => +x.toFixed(4) || 0);
const at = (nc: NcPayload, x: number, f = 1): number[] | null => {
  const v = nc.dirs && dirAt(nc.dirs, nc.timeline, to(nc, x), f);
  return v ? r4(...v) : null;
};
const [s, c] = [(d: number): number => Math.sin((d * Math.PI) / 180), (d: number): number => Math.cos((d * Math.PI) / 180)];

describe('각 → 방향(손셈)', () => {
  it('A30만 돌면 자루가 Y− 쪽으로 30도, C만 돌면 그대로, A30 C90이면 X+ 쪽, B−45 C180이면 X+ 쪽 — 테이블·머리·하나씩이 같다', () => {
    for (const k of ['table-AC', 'head-CA', 'mixed-AC'].map((v) => kinOf(v)!)) {
      expect([[30, 0, 0], [0, 0, 77], [30, 0, 90], [-30, 0, 90]].map((a) => r4(...kinDir(k, a)))).toEqual([r4(0, -0.5, c(30)), [0, 0, 1], r4(0.5, 0, c(30)), r4(-0.5, 0, c(30))]);
    }
    for (const k of ['table-BC', 'head-CB', 'mixed-BC'].map((v) => kinOf(v)!)) {
      expect([[0, 30, 0], [0, -45, 180], [0, 30, 90]].map((a) => r4(...kinDir(k, a)))).toEqual([r4(0.5, 0, c(30)), r4(s(45), 0, s(45)), r4(0, 0.5, c(30))]);
    }
  });

  it('A와 B를 쓰는 기계는 어느 축이 다른 축을 싣는지로 갈린다(A90 B90: A가 싣는 머리는 X+, B가 싣는 머리는 Y−)', () => {
    const dir = (code: string): number[] => r4(...kinDir(kinOf(code)!, [90, 90, 0]));
    expect([dir('head-AB'), dir('table-BA'), dir('mixed-BA')]).toEqual([[1, 0, 0], [1, 0, 0], [1, 0, 0]]);
    expect([dir('head-BA'), dir('table-AB'), dir('mixed-AB')]).toEqual([[0, -1, 0], [0, -1, 0], [0, -1, 0]]);
  });

  it('도는 쪽을 뒤집으면 그 축만 거꾸로, 기울지 못하는 짝(안쪽이 C)과 모르는 글은 구조가 아니다', () => {
    expect(r4(...kinDir(kinOf('table-AC-A')!, [30, 0, 0]))).toEqual(r4(0, 0.5, c(30)));
    expect(r4(...kinDir(kinOf('table-AC-C')!, [30, 0, 90]))).toEqual(r4(-0.5, 0, c(30)));
    expect(r4(...kinDir(kinOf('table-AC-AC')!, [30, 0, 90]))).toEqual(r4(0.5, 0, c(30)));
    expect([undefined, '', 'AC', 'table-CA', 'head-AC', 'mixed-CB', 'table-AA', 'table-AC-X'].map((v) => kinOf(v))).toEqual(Array(8).fill(null));
  });
});

describe('이동마다의 공구 방향', () => {
  it('G43.4 동안 두 블록 사이는 각을 고르게 잇는다: A30에서 C만 반 바퀴 돌면 원뿔을 따라(큰 원이면 위로 넘어간다), 셋째 자리로 반올림해도 같다', () => {
    const nc = fanuc('table-AC', 'G43.4 H1 Z5.', 'G1 X10. A30. F500', 'X20. C180.', 'X30. A0. C180.', 'X40. A-10.', 'X50. A10.', 'X60.');
    expect([at(nc, 10, 0), at(nc, 10, 0.5), at(nc, 10)]).toEqual([[0, 0, 1], r4(0, -s(15), c(15)), r4(0, -0.5, c(30))]);
    expect([at(nc, 20, 0.5), at(nc, 20)]).toEqual([r4(0.5, 0, c(30)), r4(0, 0.5, c(30))]);
    // A−10 → A10은 가운데서 똑바로 선다
    expect([at(nc, 50, 0), at(nc, 50, 0.5), at(nc, 50), at(nc, 60, 0.4)]).toEqual([r4(0, -s(10), c(10)), [0, 0, 1], r4(0, s(10), c(10)), r4(0, s(10), c(10))]);
    const near = fanuc('table-AC', 'G43.4 H1 Z5.', 'G1 X10. A30.0004 C89.9996 F500');
    expect(tiltOf(dirAt(near.dirs!, near.timeline, to(near, 10))!)).toBeCloseTo(30, 3);
  });

  it('끝점 제어를 켜고 끄고 다시 켠 자리마다: 꺼진 동안 기운 공구는 모르고 까닭을 말하며, 똑바로 선 것은 안다. 다시 켜면 그때의 각부터', () => {
    const nc = fanuc('table-AC', 'G43 H1 Z5.', 'G1 X10. A40. F500', 'X20.', 'X30. A0.', 'X40.', 'G43.4 H1', 'X50. A20.', 'G49', 'X60.', 'G43.4 H1', 'X70. A40.', 'G49', 'X80. A0. C0.');
    expect([10, 20, 30, 40, 50, 60, 70, 80].map((x) => at(nc, x))).toEqual([null, null, [0, 0, 1], [0, 0, 1], r4(0, -s(20), c(20)), null, r4(0, -s(40), c(40)), [0, 0, 1]]);
    expect([at(nc, 10, 0), at(nc, 10, 0.5), at(nc, 30, 0.5), at(nc, 50, 0), at(nc, 70, 0), at(nc, 80, 0.5)]).toEqual([[0, 0, 1], null, null, [0, 0, 1], r4(0, -s(20), c(20)), null]);
    expect(moveState(nc, to(nc, 20), 'mm')!.motion).toContain('공구 축 방향 모름(공구 끝점 제어 꺼짐)');
    expect(toolMarker(nc, to(nc, 20), false)).toEqual({ kind: 'cone' });
    expect(moveState(nc, to(nc, 50), 'mm')!.motion).toContain('공구 기움 20° (0, -0.342, 0.94)');
    expect(tiltedCuts(nc.dirs!, nc.moves)).toMatchObject({ unknown: to(nc, 10), first: to(nc, 50), count: 2 });
  });

  it('구조에 없는 축(A·C 기계의 B20)과 자리를 옮긴 0도(G92 C0·G52)는 모른다고 한다. 온 바퀴를 푸는 G92는 그대로', () => {
    const nc = fanuc('table-AC', 'G43.4 H1 Z5.', 'G1 X10. A30. F500', 'X20. B20.', 'X30. B0.', 'X40. C360.', 'G92 C0.', 'X50. C90.', 'G92 C0.', 'X60. C90.');
    expect([10, 20, 30, 40, 50, 60].map((x) => at(nc, x))).toEqual([r4(0, -0.5, c(30)), null, r4(0, -0.5, c(30)), r4(0, -0.5, c(30)), r4(0.5, 0, c(30)), null]);
    // C360 → G92 C0 → C90은 90도만 돈다(되감지 않는다)
    expect(at(nc, 50, 0.5)).toEqual(r4(0.5 * s(45), -0.5 * c(45), c(30)));
    expect(moveState(nc, to(nc, 20), 'mm')!.motion).toContain('공구 축 방향 모름(고른 기계 구조로 셈할 수 없는 회전축)');
    const g52 = fanuc('table-AC', 'G43.4 H1 Z5.', 'G1 X10. A30. F500', 'G52 C45.', 'X20.', 'G52 C0.', 'X30.');
    expect([10, 20, 30].map((x) => at(g52, x))).toEqual([r4(0, -0.5, c(30)), null, r4(0, -0.5, c(30))]);
  });

  it('기울인 작업 평면(G68.2·CYCLE800·PLANE)에 맞춘 공구는 평면의 법선으로 서고(580차 — 전에는 모름), 각을 다시 적으면 그 각을 따른다. 각이 모두 0인 평면은 똑바로 선다', () => {
    const nc = fanuc('table-AC', 'G1 X10. F500', 'G68.2 X0. Y0. Z0. I0. J30. K0.', 'G53.1', 'X20.', 'G69', 'G0 A0. C0.', 'G1 X30.', 'G43.4 H1', 'X40. A30.');
    // 기운 평면 안의 X20은 화면에서도 X20이다(I0 J30 = X 둘레)
    expect([10, 20, 30, 40].map((x) => at(nc, x))).toEqual([[0, 0, 1], r4(0, -0.5, c(30)), [0, 0, 1], r4(0, -0.5, c(30))]);
    expect(moveState(nc, to(nc, 20), 'mm')!.motion).toContain('공구 기움 30°');
    const swivel = 'CYCLE800(0,"T",0,57,0,0,0,30,0,0,0,0,0,1)';
    const si = sinu('table-AC', swivel, 'G1 X10 F500', 'CYCLE800(0,"T",0,57,0,0,0,0,0,0,0,0,0,1)', 'X20', 'TRAORI', 'X30 A=30 C=0');
    expect([10, 20, 30].map((x) => at(si, x))).toEqual([r4(0, -0.5, c(30)), [0, 0, 1], r4(0, -0.5, c(30))]);
    const h = heid('table-AC', '3 PLANE SPATIAL SPA+30 SPB+0 SPC+0 STAY', '4 L A+Q120 C+Q122 R0 FMAX', '5 L X+10 F500', '6 PLANE RESET STAY', '7 L A+0 C+0 R0 FMAX', '8 L X+20', '9 L X+30 A+30 M128');
    expect([10, 20, 30].map((x) => at(h, x))).toEqual([r4(0, -0.5, c(30)), [0, 0, 1], r4(0, -0.5, c(30))]);
  });

  it('Heidenhain: M128은 그 블록부터, M129는 그 블록 뒤에. FUNCTION TCPM은 PATHCTRL VECTOR면 두 방향의 평면으로 잇고 AXIS SPAT은 모른다', () => {
    const nc = heid('table-BC', '3 L X+10 B+30 F500 M128', '4 L X+20 C+90', '5 L X+30 R0 FMAX M129', '6 L X+40', '7 L X+50 B+0 C+0', '8 L X+60');
    expect([10, 20, 30, 40, 50, 60].map((x) => at(nc, x))).toEqual([r4(0.5, 0, c(30)), r4(0, 0.5, c(30)), r4(0, 0.5, c(30)), null, [0, 0, 1], [0, 0, 1]]);
    const axis = (mode: string): NcPayload => heid('table-BC', `3 FUNCTION TCPM F TCP ${mode}`, '4 L X+10 B+45 F500', '5 L X+20 C+90', '6 FUNCTION RESET TCPM', '7 L X+30');
    // 각을 이으면 원뿔(45도 그대로), 평면으로 이으면 가운데가 35.26도(벡터와 같다 — 578차)
    expect(['AXIS POS PATHCTRL AXIS', 'AXIS POS PATHCTRL VECTOR'].map((m) => +tiltOf(dirAt(axis(m).dirs!, axis(m).timeline, to(axis(m), 20), 0.5)!).toFixed(4))).toEqual([45, 35.2644]);
    expect([10, 20, 30].map((x) => at(axis('AXIS SPAT PATHCTRL AXIS'), x))).toEqual([null, null, null]);
    expect(at(axis('AXIS POS PATHCTRL AXIS'), 30)).toBeNull();
    expect(axis('AXIS POS PATHCTRL AXIS').warnItems.map((w) => w.text).join()).not.toContain('FUNCTION');
  });

  it('G43.5의 I J K(공구 방향)는 읽지 않아, 적힌 블록부터 똑바로 선 척하지 않고 모른다고 한다. 구조를 고르지 않으면 전과 같다', () => {
    const l = ['G43.5 H1 Z5.', 'G1 X10. F500', 'X20. I0. J-0.5 K0.866', 'X30.', 'G43.4 H1', 'X40. A30. C0.', 'X50. I1.'];
    const nc = fanuc('table-AC', ...l);
    expect([10, 20, 30, 40, 50].map((x) => at(nc, x))).toEqual([[0, 0, 1], null, null, r4(0, -0.5, c(30)), r4(0, -0.5, c(30))]);
    expect('dirs' in fanuc(undefined, ...l)).toBe(false);
  });

  it('Haas G234·Sinumerik TRAORI도 같고, 원점 복귀(G28 A0 C0)와 증분 각을 따른다', () => {
    const haas = view('a.nc', FAN('G234 H1 Z5.', 'G1 X10. B30. F500', 'G91 X10. C45.', 'X10. C45.', 'G90 G49', 'G28 B0. C0.', 'X40.', '(HAAS VF-2)').replace('O1', 'O01000 (HAAS VF-2)\nG187 P3 E0.1'), 'mixed-BC');
    expect([10, 20, 30, 40].map((x) => at(haas, x))).toEqual([r4(0.5, 0, c(30)), r4(0.5 * c(45), 0.5 * s(45), c(30)), r4(0, 0.5, c(30)), [0, 0, 1]]);
    const si = sinu('table-AC', 'TRAORI', 'G1 X10 A=30 C=350 F500', 'X20 C=DC(10)', 'TRAFOOF', 'X30');
    // DC는 가까운 쪽(350 → 370): 가운데가 0도 자리
    expect([at(si, 20, 0.5), at(si, 20), at(si, 30)]).toEqual([r4(0, -0.5, c(30)), r4(0.5 * s(10), -0.5 * c(10), c(30)), null]);
  });

  it('고르지 않으면·회전축이나 기울임이 없으면 전과 같다(자료·경고·장면까지)', () => {
    const text = FAN('G43.4 H1 Z5.', 'G1 X10. A30. C45. F500', 'X20. B-10.');
    const plain = view('a.nc', text);
    expect('dirs' in plain).toBe(false);
    expect(plain.warnItems.map((w) => w.text)).toEqual(expect.arrayContaining(['G43.4 공구 끝점 제어는 위치만 그림(회전축 무시)', '회전축(A·B·C)은 무시함']));
    expect(view('a.nc', text, 'table-CA')).toEqual({ ...plain });
    // 구조를 골라도 3축 프로그램과 C만 도는 프로그램에는 방향이 없다
    for (const l of [['G1 X10. F500'], ['G43.4 H1 Z5.', 'G1 X10. C90. F500', 'X20. A0. C180.']]) {
      const nc = fanuc('table-AC', ...l);
      expect('dirs' in nc).toBe(false);
      expect(nc.moves.points).toEqual(fanuc(undefined, ...l).moves.points);
    }
    // 정보 탭의 고르기는 회전축 낱말이 있는 프로그램에 나온다(Heidenhain·Sinumerik도)
    const rot = (name: string, t: string): unknown => (parseForView(name, new TextEncoder().encode(t)).scene.meta as { rotaryAxes?: boolean }).rotaryAxes;
    expect([rot('a.nc', text), rot('a.h', '0 BEGIN PGM A MM\n1 TOOL CALL 1 Z S1\n2 L X+0 Y+0 Z+0 R0 FMAX M128\n3 L X+10 A+30 F100\n4 END PGM A MM'), rot('a.mpf', 'G17 G90\nTRAORI\nG0 X0 Y0 Z0\nG1 X10 A=30 F100\nM30')]).toEqual([true, true, true]);
    // 고르면 경로는 그대로이고, 끝점 제어 동안에는 「무시함」이 아니다
    const on = view('a.nc', text, 'table-AC');
    expect(on.moves.points).toEqual(plain.moves.points);
    expect(on.warnItems.map((w) => w.text).filter((t) => /회전축|G43\.4/.test(t))).toEqual([]);
    // 선반의 C축은 공구를 기울이지 않는다
    expect('dirs' in parseForView('a.nc', new TextEncoder().encode('O1\nG50 S2000\nT0101\nG96 S200 M3\nG0 X50. Z2.\nG1 Z-10. F0.2\nG0 X60. A30.\nM30'), { lathe: true, machine: { axes5: 'table-AC' } }).nc!).toBe(false);
  });
});

describe('Sinumerik A2= B2= C2=(각으로 적은 공구 방향)', () => {
  it('ORIEULER는 Z → 새 X, ORIRPY는 Z → 새 Y → 새 X 차례(손셈). 벡터와 같은 길이라 구조를 고르지 않아도 기운다', () => {
    const nc = sinu(undefined, 'TRAORI', 'ORIEULER', 'G1 X10 A2=0 B2=30 C2=0 F500', 'X20 A2=90 B2=30', 'X30', 'ORIRPY', 'X40 A2=30 B2=0 C2=0', 'X50 A2=0 B2=30 C2=90', 'X60 A2=90 B2=30 C2=0');
    expect([10, 20, 30, 40, 50, 60].map((x) => at(nc, x))).toEqual([r4(0, -0.5, c(30)), r4(0.5, 0, c(30)), r4(0.5, 0, c(30)), r4(0, -0.5, c(30)), r4(0, 0.5, c(30)), [0, -1, 0]]);
    expect(nc.warnItems.map((w) => w.text).filter((t) => t.includes('무시함'))).toEqual([]);
    // 같은 방향의 벡터와 자료까지 같다(두 블록 사이 큰 원 보간도)
    const vec = sinu(undefined, 'TRAORI', 'ORIEULER', `G1 X10 A3=0 B3=${-s(30)} C3=${c(30)} F500`, `X20 A3=0.5 B3=0 C3=${c(30)}`);
    expect(at(nc, 20, 0.5)).toEqual(at(vec, 20, 0.5));
    // 세 축이 모두 도는 자리: Rz(40)·Ry(20)·Rx(10)·z를 따로 쓴 행렬로
    const any = sinu(undefined, 'ORIRPY', 'G1 X10 A2=10 B2=20 C2=40 F500');
    expect(at(any, 10)).toEqual(r4(...mul(mul(rot(2, 40), rot(1, 20)), rot(0, 10)).map((r) => r[2]!)));
  });

  it('규약을 적지 않으면 기계 데이터가 정해 전처럼 무시하고, 값이 모자라면 무시하되 방향은 모른다고 한다', () => {
    const none = sinu(undefined, 'G1 X10 A2=0 B2=30 C2=0 F500');
    expect('dirs' in none).toBe(false);
    expect(none.warnItems.map((w) => w.text)).toEqual(expect.arrayContaining(["Siemens 낱말 'A2'은(는) 무시함", "Siemens 낱말 'B2'은(는) 무시함", "Siemens 낱말 'C2'은(는) 무시함"]));
    expect('dirs' in sinu(undefined, 'ORIEULER', 'ORIVIRT1', 'G1 X10 A2=0 B2=30 C2=0 F500')).toBe(false);
    for (const k of [undefined, 'table-AC']) {
      const part = sinu(k, 'ORIRPY', 'G1 X10 F500', 'X20 A2=30', 'X30', 'X40 A2=0 B2=0 C2=0', 'X50 A2=30 B2=0 C2=0');
      expect([10, 20, 30, 40, 50].map((x) => at(part, x))).toEqual([[0, 0, 1], null, null, [0, 0, 1], r4(0, -0.5, c(30))]);
      expect(part.warnItems.map((w) => w.text)).toContain("Siemens 낱말 'A2'은(는) 무시함");
    }
  });
});

/** 따로 쓴 셈: 공작물을 테이블 축으로 실제로 돌린 자리에서 기계의 공구 방향을 되돌려 읽는다 */
type M3 = number[][];
const rot = (axis: number, deg: number): M3 => {
  const [C, S] = [c(deg), s(deg)];
  return [[[1, 0, 0], [0, C, -S], [0, S, C]], [[C, 0, S], [0, 1, 0], [-S, 0, C]], [[C, -S, 0], [S, C, 0], [0, 0, 1]]][axis]!;
};
const mul = (a: M3, b: M3): M3 => a.map((r) => [0, 1, 2].map((j) => r[0]! * b[0]![j]! + r[1]! * b[1]![j]! + r[2]! * b[2]![j]!));
const flip = (a: M3): M3 => [0, 1, 2].map((i) => [0, 1, 2].map((j) => a[j]![i]!));
function physical(code: string, ang: readonly number[]): number[] {
  const [kind, pair, back = ''] = code.split('-') as [string, string, string?];
  const [p, q] = [...pair].map((x) => 'ABC'.indexOf(x)) as [number, number];
  const turn = (k: number): number => ang[k]! * (back.includes('ABC'[k]!) ? -1 : 1);
  // 머리 축은 + 쪽으로, 테이블 축은 공작물이 반대로 돈다. 먼저 적은 축이 뒤 축을 싣는다
  const head = kind === 'head' ? mul(rot(p, turn(p)), rot(q, turn(q))) : kind === 'mixed' ? rot(p, turn(p)) : rot(0, 0);
  const work = kind === 'table' ? mul(rot(p, -turn(p)), rot(q, -turn(q))) : kind === 'mixed' ? rot(q, -turn(q)) : rot(0, 0);
  return mul(flip(work), head).map((r) => r[2]!);
}

describe('무작위 견줌(작게)', () => {
  let seed = 579;
  // 아래 비트는 짧게 되풀이되어(% 8이면 여덟 번마다) 위 비트를 쓴다
  const rnd = (n: number): number => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) >>> 12) % n;
  const CODES = ['table-AC', 'table-BC', 'head-CA', 'head-CB', 'mixed-BC', 'mixed-AC', 'mixed-AB', 'mixed-BA', 'table-AB', 'table-BA', 'head-AB', 'head-BA'];

  it('열두 구조 × 뒤집기: 공작물을 돌려 본 방향과 같다', () => {
    for (const code of CODES)
      for (const back of ['', `-${code.at(-1)}`, `-${code.at(-2)}`, `-${code.slice(-2)}`]) {
        const a = [rnd(720) - 360, rnd(720) - 360, rnd(720) - 360];
        const k = kinOf(code + back)!;
        a[3 - k.outer - k.inner] = 0;
        kinDir(k, a).forEach((v, i) => expect(v, code + back).toBeCloseTo(physical(code + back, a)[i]!, 9));
      }
  });

  it('켜고 끄고 다시 켜며 각·증분 각·벡터가 섞인 프로그램: 블록마다 따라간 상태와 이동 처음·가운데·끝이 같다', () => {
    const near = (v: readonly number[]): boolean => v[2]! > 0 && Math.hypot(v[0]!, v[1]!) < 1e-3;
    let known = 0;
    let unknown = 0;
    for (let run = 0; run < 24; run++) {
      const code = CODES[run % CODES.length]!;
      const [x1, x2] = [...code.slice(-2)] as [string, string];
      const lines: string[] = [];
      /** 이동마다 [X, 처음, 가운데, 끝]의 방향(모르면 null) */
      const want: [number, (readonly number[])?, (readonly number[])?, (readonly number[])?][] = [];
      const [k1, k2] = ['ABC'.indexOf(x1), 'ABC'.indexOf(x2)] as [number, number];
      const inner = code.startsWith('head') ? k2 : k1;
      // 상태: 축마다의 각(모르면 undefined)과 벡터, 끝점 제어
      let ang: (number | undefined)[] = [0, 0, 0];
      let vec: number[] | null = null;
      let tcp = false;
      const full = (a: (number | undefined)[]): a is number[] => a[k1] !== undefined && a[k2] !== undefined;
      const now = (a: (number | undefined)[], w: number[] | null): number[] | undefined => {
        if (w) return w;
        if (!full(a)) return k1 + k2 - inner === 2 && a[inner] === 0 ? [0, 0, 1] : undefined;
        const v = physical(code, a);
        return tcp || near(v) ? v : undefined;
      };
      const mix = (a: readonly number[], b: readonly number[]): number[] => {
        const m = a.map((q, i) => q + b[i]!);
        return m.map((q) => q / Math.hypot(...(m as [number, number, number])));
      };
      for (let n = 1; n <= 30; n++) {
        const op = rnd(9);
        const X = n * 10;
        if (op === 0) {
          tcp = !tcp;
          lines.push(tcp ? 'TRAORI' : 'TRAFOOF');
        }
        const from = now(ang, vec);
        if (op <= 2) {
          // 움직이기만
          lines.push(`G1 X${X} F500`);
          want.push([X, from, from, from]);
          continue;
        }
        const was = vec ? null : ang;
        let word: string;
        if (op === 3) {
          const v = [rnd(7) - 3, rnd(7) - 3, 4];
          const l = Math.hypot(...(v as [number, number, number]));
          word = `A3=${v[0]} B3=${v[1]} C3=${v[2]}`;
          vec = v.map((q) => q / l);
          // 똑바로 선 벡터면 기우는 축은 0도
          ang = v[0] || v[1] ? [undefined, undefined, undefined] : [0, 0, ang[2]];
        } else {
          // 두 축을 모두, 또는 하나만 적는다(증분은 지금 각을 아는 축만)
          const put = op === 4 ? [k1] : op === 5 ? [k2] : [k1, k2];
          const inc = op === 7 && ang[k1] !== undefined;
          ang = ang.slice();
          word = put
            .map((k) => {
              const step = k === 2 || k === k2 ? rnd(5) * 30 - 60 : rnd(5) * 15 - 30;
              const rel = inc && k === k1;
              ang[k] = (rel ? ang[k]! : 0) + step;
              return `${'ABC'[k]}=${rel ? `IC(${step})` : step}`;
            })
            .join(' ');
          vec = null;
        }
        lines.push(`G1 X${X} ${word} F500`);
        const end = now(ang, vec);
        // 두 끝의 각을 모두 알면 각을 고르게, 아니면 두 방향의 가운데. 모르는 방향으로 가거나 모르는 방향에서 오는 블록은 닿을 때까지 모른다
        const turns = was && !vec && full(was) && full(ang);
        const mid = turns ? now(was.map((q, i) => ((q ?? 0) + (ang[i] ?? 0)) / 2), null) : from && end ? mix(from, end) : undefined;
        want.push([X, turns || end ? from : undefined, mid, end]);
      }
      const nc = sinu(code, ...lines);
      if (!nc.dirs) continue;
      const text = `${code}\n${lines.join('\n')}`;
      for (const [X, a, b, e] of want) {
        const i = to(nc, X);
        for (const [f, w] of [[1e-9, a], [0.5, b], [1, e]] as const) {
          const got = dirAt(nc.dirs, nc.timeline, i, f);
          if (w) known++;
          else unknown++;
          if (!w) expect(got, `${text}\nX${X} f${f}`).toBeNull();
          else w.forEach((q, k) => expect(got?.[k], `${text}\nX${X} f${f}`).toBeCloseTo(q, 4));
        }
      }
    }
    // 비어 있지 않다: 아는 자리와 모르는 자리를 모두 넉넉히 견줬다
    expect([known > 500, unknown > 200]).toEqual([true, true]);
  });
});

describe('화면과 설정', () => {
  it('방향 선이 각에서도 나오고, 깎기는 똑바로 선 이동만 하고 기운 이동 수와 첫 줄을 말한다(581차)', () => {
    const text = FAN('G43.4 H1 Z5.', 'G1 X10. A0. F500', 'X60. A45.', 'Y60. C90.');
    const scene = loadNcFile('a.nc', text, { gcode: { machine: { axes5: 'table-AC' } } }).scene;
    const l = scene.lines.find((x) => x.id === 'tool-dir')!;
    const tip = [...l.positions.slice(-6)];
    const v = [0, 1, 2].map((k) => tip[k + 3]! - tip[k]!);
    expect(tiltOf(v)).toBeCloseTo(45, 2);
    expect(v[0]! / Math.hypot(v[0]!, v[1]!)).toBeCloseTo(1, 4);
    expect(loadNcFile('a.nc', text).scene.lines.some((x) => x.id === 'tool-dir')).toBe(false);
    const nc = view('a.nc', text, 'table-AC');
    const why = (n: NcPayload, t: string): ReturnType<typeof simBlocker> => simBlocker({ kind: 'gcode', lathe: false, rotaryAxes: true, text: t, hasCut: true, dirs: n.dirs!, moves: n.moves });
    expect([why(nc, text), faceMoves(nc.moves, nc.faces!, 0).skip]).toEqual([null, { count: 2, move: to(nc, 60), line: 8 }]);
    const only = FAN('G43.4 H1 Z5.', 'G1 X60. A45. F500', 'Y60. C90.');
    expect(why(view('a.nc', only, 'table-AC'), only)).toEqual({ code: 'rotary', line: 7, tilted: 2 });
  });

  it('설정은 기억되고(모르는 값은 비움) 바꾸면 다시 읽는다', () => {
    const base = defaultSettings();
    expect([base.axes5, parseSettings('{"axes5":3}').axes5, parseSettings('{"axes5":"head-CB-C"}').axes5]).toEqual(['', '', 'head-CB-C']);
    expect(settingsOpenOptions(base)).toEqual({});
    expect(settingsOpenOptions({ ...base, axes5: 'table-AC' })).toEqual({ machine: { axes5: 'table-AC' } });
    expect(settingsNeedReparse(base, { ...base, axes5: 'table-AC' })).toBe(true);
  });
});
