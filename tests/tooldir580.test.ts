/**
 * 580차 기울인 작업 평면(3+2축)에 맞춰 선 공구 — G68.2 뒤의 G53.1·G53.6(Haas G253), CYCLE800, PLANE … TURN|MOVE와 STAY 뒤의 `L A+Q120 C+Q122`.
 * 답은 손셈과 따로 쓴 상태 모형. 전에는 경로만 기울고 공구는 똑바로 서 있었다(기계 구조를 고르면 「방향 모름」)
 */
import { describe, expect, it } from 'vitest';
import { moveState, toolMarker } from '../src/app/doc-late';
import { parseForView } from '../src/app/payload';
import type { NcPayload } from '../src/app/protocol';
import { comparePaths, turnText, type PathCompare } from '../src/compare';
import { loadNcFile } from '../src/index';
import { faceMoves } from '../src/sim/face';
import { simBlocker } from '../src/sim/setup';
import { dirAt, planeNormal, tiltedCuts } from '../src/tooldir';

const view = (name: string, text: string, axes5?: string, turns = false): NcPayload => parseForView(name, new TextEncoder().encode(text), { ...(axes5 ? { machine: { axes5 } } : {}), ...(turns ? { turns } : {}) }).nc!;
type Make = (axes5: string | undefined, ...l: string[]) => NcPayload;
const FAN = (...l: string[]): string => ['%', 'O1', 'G21 G17 G90 G54', 'T1 M6', 'S5000 M3', 'G0 X0 Y0 Z0', ...l, 'M30', '%'].join('\n');
const fanuc: Make = (k, ...l) => view('a.nc', FAN(...l), k);
const haas: Make = (k, ...l) => view('a.nc', FAN(...l).replace('O1', 'O01000 (HAAS VF-2)\nG187 P3 E0.1'), k);
const sinu: Make = (k, ...l) => view('a.mpf', ['G17 G90 G71', 'T1 D1 M6', 'S5000 M3', 'G0 X0 Y0 Z0', ...l, 'M30'].join('\n'), k);
const heid: Make = (k, ...l) => view('a.h', ['0 BEGIN PGM A MM', '1 TOOL CALL 1 Z S1000', '2 L X+0 Y+0 Z+0 R0 FMAX M3', ...l, '99 END PGM A MM'].join('\n'), k);
/** 넣은 줄 l번째(0부터)가 만든 마지막 이동 */
const HEAD = new Map<Make, number>([[fanuc, 6], [haas, 7], [sinu, 4], [heid, 3]]);
const of = (make: Make, nc: NcPayload, l: number): number => {
  for (let i = nc.moves.count - 1; i >= 0; i--) if (nc.moves.line[i] === HEAD.get(make)! + l) return i;
  throw new Error(`이동 없음 ${l}`);
};
const r4 = (...v: number[]): number[] => v.map((x) => +x.toFixed(4) || 0);
/** 줄 l의 이동을 f만큼 지났을 때의 방향(모르면 null, 자료가 없으면 undefined) */
const at = (make: Make, nc: NcPayload, l: number, f = 1): number[] | null | undefined => {
  if (!nc.dirs) return undefined;
  const v = dirAt(nc.dirs, nc.timeline, of(make, nc, l), f);
  return v && r4(...v);
};
const s = (d: number): number => Math.sin((d * Math.PI) / 180);
const c = (d: number): number => Math.cos((d * Math.PI) / 180);
const UP = [0, 0, 1];
/** X 둘레로 30도 기운 평면의 법선 */
const N30 = r4(0, -0.5, c(30));
/** 고르지 않은 것과 고른 것이 같은 답인지 함께 본다 */
const KINS = [undefined, 'table-AC', 'head-CB'];

describe('Fanuc·Haas: G68.2는 좌표만, G53.1이 공구를', () => {
  it('G53.1부터 평면의 법선으로 서고 G43 접근·구멍 사이클도 그대로이며, G69 뒤에는 회전축을 0도로 적을 때까지 모른다', () => {
    const l = ['G1 X5. F500', 'G68.2 X10. Y0. Z0. I0. J30. K0.', 'G0 X1. Y1.', 'G53.1', 'G43 H1 Z50.', 'G1 X20.', 'G81 X5. Y5. Z-5. R2. F100', 'G80', 'G69', 'G0 Z100.', 'G0 A0. B0. C0.', 'X50.', 'G68.2 X0. Y0. Z0. I90. J30. K0.', 'G53.6', 'X60.'];
    for (const k of KINS) {
      const nc = fanuc(k, ...l);
      // I90 J30: X 둘레로 30도 기운 것을 Z 둘레로 90도 → X+ 쪽
      expect([0, 2, 4, 5, 6, 9, 11, 14].map((i) => at(fanuc, nc, i)), k).toEqual([UP, UP, N30, N30, N30, null, UP, r4(0.5, 0, c(30))]);
      expect(at(fanuc, nc, 5, 0.3), k).toEqual(N30);
      expect(moveState(nc, of(fanuc, nc, 5), 'mm')!.motion).toContain('공구 기움 30° (0, -0.5, 0.866)');
      expect(moveState(nc, of(fanuc, nc, 9), 'mm')!.motion).toContain('공구 축 방향 모름(공구 끝점 제어 꺼짐)');
      expect(toolMarker(nc, of(fanuc, nc, 5), false).axis!.map((v) => +v.toFixed(4))).toEqual(N30);
      // 구멍은 그 축을 따라 들어간다
      const hole = of(fanuc, nc, 6);
      const p = nc.moves.points;
      const d = [0, 1, 2].map((q) => p[hole * 3 + 3 + q]! - p[hole * 3 + q]!);
      expect(r4(...d.map((v) => v / Math.hypot(...(d as [number, number, number]))))).toEqual(N30);
    }
  });

  it('G53.1이 없으면 전과 같다(자료 없음). 한 블록에 함께 적거나 P1·원점·배율·좌표 회전이 끼어도 법선이고, 새 평면은 다시 맞출 때까지 모른다', () => {
    for (const k of KINS) {
      expect('dirs' in fanuc(k, 'G68.2 X0. Y0. Z0. I0. J30. K0.', 'G1 X20. F500', 'G69', 'X30.')).toBe(false);
      const one = fanuc(k, 'G68.2 X0. Y0. Z5. I0. J30. K0. G53.1', 'G68 X0. Y0. R45.', 'G51 X0. Y0. Z0. P2.', 'G1 X20. F500');
      expect(at(fanuc, one, 3), k).toEqual(N30);
      // P1: X-Y-Z(고정 축) — Y 둘레 30도만이면 X+ 쪽
      const p1 = fanuc(k, 'G68.2 P1 X0. Y0. Z0. I0. J30. K0.', 'G53.1', 'G1 X20. F500', 'G68.2 X0. Y0. Z0. I0. J30. K0.', 'X30.', 'G53.1', 'X40.');
      expect([2, 4, 6].map((i) => at(fanuc, p1, i)), k).toEqual([r4(0.5, 0, c(30)), null, N30]);
      expect(moveState(p1, of(fanuc, p1, 4), 'mm')!.motion).toContain('공구 축 방향 모름(기울인 작업 평면)');
      // 그리지 않는 꼴(P3)에 맞춘 공구는 모르고, 평면이 없는 G53.1은 아무것도 하지 않는다
      const p3 = fanuc(k, 'G68.2 X0. Y0. Z0. I0. J30. K0.', 'G53.1', 'G1 X20. F500', 'G69', 'G68.2 P3 X0. Y0. Z0. I1. J0. K0.', 'G53.1', 'X30.', 'G69', 'G0 A0. B0. C0.', 'G53.1', 'X40.');
      expect([2, 6, 10].map((i) => at(fanuc, p3, i)), k).toEqual([N30, null, UP]);
    }
  });

  it('각이 모두 0인 평면은 G53.1에서 똑바로 서고(그 전에는 그대로), 끝점 제어가 켜진 동안에는 평면을 꺼도 방향을 안다', () => {
    for (const k of KINS) {
      const nc = fanuc(k, 'G68.2 X0. Y0. Z0. I0. J30. K0.', 'G53.1', 'G1 X10. F500', 'G69', 'G68.2 X0. Y0. Z0. I0. J0. K0.', 'X20.', 'G53.1', 'X30.', 'G69', 'X40.');
      expect([2, 5, 7, 9].map((i) => at(fanuc, nc, i)), k).toEqual([N30, null, UP, UP]);
      const tcp = fanuc(k, 'G68.2 X0. Y0. Z0. I0. J30. K0.', 'G53.1', 'G43.4 H1 Z10.', 'G69', 'G1 X10. F500', 'G49', 'X20.');
      expect([2, 4, 6].map((i) => at(fanuc, tcp, i)), k).toEqual([N30, N30, null]);
      // 0도가 아닌 각을 적은 앞부분은 구조를 골라야 안다(전과 같음)
      const pre = fanuc(k, 'G0 A40. C10.', 'G1 X10. F500', 'G0 A0. B0. C0.', 'X20.', 'G68.2 X0. Y0. Z0. I0. J30. K0.', 'G53.1', 'X30.');
      expect([1, 3, 6].map((i) => at(fanuc, pre, i)), k).toEqual([null, UP, N30]);
    }
  });

  it('평면 안에서 회전축이나 방향 벡터(G43.5)를 적으면 그쪽이 이긴다: 모르게 되고, 원점 복귀·0도면 똑바로. 증분은 어디서 더하는지 몰라 모른다', () => {
    for (const k of KINS) {
      const set = ['G68.2 X0. Y0. Z0. I0. J30. K0.', 'G53.1', 'G1 X10. F500'];
      const nc = fanuc(k, ...set, 'C20.', 'X20.', 'G91 G28 A0. B0. C0.', 'G90 G1 X30.', 'G53.1', 'X40.', 'G91 A0.', 'G90 X50.');
      expect([2, 4, 6, 8, 10].map((i) => at(fanuc, nc, i)), k).toEqual([N30, null, UP, N30, null]);
      const ijk = fanuc(k, ...set, 'G43.5 H1', 'X20.', 'X30. I0. J0. K1.', 'X40.');
      expect([2, 4, 6].map((i) => at(fanuc, ijk, i)), k).toEqual([N30, N30, null]);
    }
    // 구조를 고르고 두 각을 모두 적으면 그 각의 방향이 평면의 법선일 때만 안다(G53.1 대신 손으로 적은 각)
    const by = (...l: string[]): (number[] | null | undefined)[] => {
      const nc = fanuc('table-AC', ...l, 'G1 X10. F500');
      return [at(fanuc, nc, l.length)];
    };
    expect(by('G0 A30. C0.', 'G68.2 X0. Y0. Z0. I0. J30. K0.')).toEqual([N30]);
    expect(by('G68.2 X0. Y0. Z0. I0. J30. K0.', 'G0 A-30. C180.')).toEqual([N30]);
    expect(by('G68.2 X0. Y0. Z0. I0. J30. K0.', 'G0 A31. C0.')).toEqual([null]);
    expect('dirs' in fanuc(undefined, 'G0 A30. C0.', 'G68.2 X0. Y0. Z0. I0. J30. K0.', 'G1 X10. F500')).toBe(false);
  });

  it('Haas G253은 G268 평면에 맞추고(전에는 「지원하지 않는 G253」), G269가 끈다. 다른 방언의 G253은 전처럼 알린다', () => {
    for (const k of KINS) {
      const nc = haas(k, 'G43 H1 Z50.', 'G268 X0. Y0. Z0. I30. J0. K0. Q123', 'G1 X10. F500', 'G253', 'X20.', 'G269', 'X30.', 'G0 A0. B0. C0.', 'X40.');
      expect([2, 4, 6, 8].map((i) => at(haas, nc, i)), k).toEqual([UP, N30, null, UP]);
      expect(nc.warnItems.map((w) => w.text).join()).not.toContain('G253');
      // 각을 적지 않은 G268은 그때 주축이 보는 쪽의 평면이라, 이미 기운 공구를 똑바로 세웠다고 하지 않는다
      const as = haas(k, 'G268 X0. Y0. Z0. I30. J0. K0. Q123', 'G253', 'G1 X10. F500', 'G269', 'G268 X0. Y0. Z0.', 'G253', 'X20.');
      expect([2, 6].map((i) => at(haas, as, i)), k).toEqual([N30, null]);
    }
    expect(fanuc(undefined, 'G253').warnItems.map((w) => w.text)).toContain('지원하지 않는 G253');
  });
});

describe('Sinumerik CYCLE800', () => {
  const swivel = (a: number, dir: string, st = 0, mode = 57): string => `CYCLE800(1,"T",${st},${mode},0,0,0,${a},0,0,0,0,0${dir && `,${dir}`})`;

  it('_DIR이 1·−1이면 공구가 새 평면의 Z로, 0(셈만)이면 그대로, 적지 않으면 모른다. CYCLE800()은 축을 되돌리지 않는다', () => {
    for (const k of KINS) {
      const nc = sinu(k, swivel(30, '1'), 'G1 X10 F500', 'CYCLE800()', 'X20', swivel(0, '-1'), 'X30', swivel(30, '-1'), 'X40', swivel(45, '0'), 'X50', swivel(0, '1'), swivel(45, '0'), 'X60', 'TRAFOOF', swivel(30, '1'), swivel(30, ''), 'X70');
      expect([1, 3, 5, 7, 9, 12, 16].map((i) => at(sinu, nc, i)), k).toEqual([N30, null, UP, N30, null, UP, null]);
      // 만의 자리(돌리지 않음), 공구 세우기(백의 자리), 투영 각, G18
      for (const l of [[swivel(30, '1', 10000)], [swivel(30, '1', 100)], [swivel(30, '1', 0, 185)], ['G18', swivel(30, '1')]]) {
        const no = sinu(k, swivel(30, '1'), 'G1 X10 F500', ...l, 'X20');
        expect([at(sinu, no, 1), at(sinu, no, 2 + l.length)], l.join()).toEqual([N30, null]);
      }
    }
  });

  it('더하기 평면은 사이의 프레임까지 이은 법선, 평면 위의 TRANS·ROT는 공구를 돌리지 않는다. 벡터(A3=)와 0도로 적은 각이 이긴다', () => {
    for (const k of KINS) {
      // X 둘레 30도 뒤 AROT Z90, 그 위에서 X 둘레 30도 더: 새 X는 화면의 (0, cos30, sin30)
      const nc = sinu(k, swivel(30, '1'), 'AROT Z90', 'G1 X10 F500', swivel(30, '1', 1), 'X20', 'ROT X20', 'X30', 'TRAORI', 'X40 A3=1 B3=0 C3=0', 'ROT', 'X50 A=0 B=0 C=0', 'X60');
      const add = r4(0.5, -0.5 * c(30), c(30) * c(30));
      expect([2, 4, 6].map((i) => at(sinu, nc, i)), k).toEqual([N30, add, add]);
      expect([at(sinu, nc, 8), at(sinu, nc, 10), at(sinu, nc, 11, 0)], k).toEqual([r4(...[0, 1, 2].map((i) => mul(mul(mul(rot(0, 30), rot(2, 90)), rot(0, 30)), rot(0, 20))[i]![0]!)), UP, UP]);
    }
  });
});

describe('Heidenhain PLANE', () => {
  it('TURN·MOVE는 돌리고 STAY는 돌리지 않는다. RESET TURN|MOVE는 0도로, RESET STAY는 회전축을 적을 때까지 모른다', () => {
    const sp = (how: string): string => `PLANE SPATIAL SPA+30 SPB+0 SPC+0 ${how}`;
    for (const k of KINS) {
      const nc = heid(k, sp('TURN FMAX SEQ-'), 'L X+10 F500', 'PLANE RESET TURN F1000', 'L X+20', sp('MOVE DIST50 F1000'), 'L X+30', 'PLANE RESET STAY', 'L X+40', 'L A+0 B+0 C+0 R0 FMAX', 'L X+50', sp('STAY'), 'L X+60', sp('TURN'), 'L X+70', 'PLANE RESET MOVE DIST50 F1000', 'L X+80', sp(''), 'L X+90');
      expect([1, 3, 5, 7, 9, 11, 13, 15, 17].map((i) => at(heid, nc, i)), k).toEqual([N30, UP, N30, null, UP, UP, N30, UP, null]);
    }
  });

  it('STAY 뒤의 Q120~Q122: 두 축이면(나눠 적어도) 닿은 뒤부터 안다. 하나면 그 축만으로 닿는 평면일 때만, 짝이 어긋나거나 다른 평면이면 모른다', () => {
    const go = (k: string | undefined, ...l: string[]): (number[] | null | undefined)[] => {
      const nc = heid(k, ...l, 'L X+90 F500');
      return [at(heid, nc, l.length)];
    };
    const n = r4(0.5, 0, c(30));
    const b30 = 'PLANE SPATIAL SPA+0 SPB+30 SPC+0 STAY';
    const both = 'PLANE SPATIAL SPA+20 SPB+30 SPC+0 STAY';
    for (const k of KINS) {
      const nc = heid(k, b30, 'L X+10 F500', 'L X+20 A+Q120 C+Q122 R0 FMAX', 'L X+30 F500');
      expect([[1, 1], [2, 0.5], [2, 1], [3, 0]].map(([i, f]) => at(heid, nc, i!, f)), k).toEqual([UP, null, n, n]);
      expect(go(k, b30, 'L C+Q122 FMAX', 'L A+Q120 FMAX'), k).toEqual([n]);
      expect(go(k, b30, 'L B+Q121 R0 FMAX'), k).toEqual([n]);
      expect(go(k, 'PLANE EULER EULPR+0 EULNU+30 EULROT+0 STAY', 'L A+Q120 B+Q121 C+Q122 R0 FMAX'), k).toEqual([N30]);
      // 앞에 맞춘 평면이 있어 자료가 있는 채로: 모르는 꼴
      const lead = ['PLANE SPATIAL SPA+30 SPB+0 SPC+0 TURN', 'L X+5 F500', 'PLANE RESET TURN'];
      for (const l of [[both, 'L B+Q121 FMAX'], [b30, 'L A+Q122 C+Q120 FMAX'], [b30, 'L A-Q120 C+Q122 FMAX'], ['PLANE AXIAL B+45 TURN']]) expect(go(k, ...lead, ...l), `${k} ${l.join()}`).toEqual([null]);
      // C만 돌린 똑바로 선 공구는 그대로 똑바로
      expect(go(k, ...lead, b30, 'L C+Q122 FMAX'), k).toEqual([UP]);
    }
  });

  it('EULER·VECTOR·POINTS·RELATIVE·사이클 19·DIN/ISO도 같다. RELATIVE는 앞 평면에서 더 기운 법선', () => {
    const last = (nc: NcPayload): number[] | null => {
      if (!nc.dirs) return null;
      const v = dirAt(nc.dirs, nc.timeline, nc.moves.count - 1);
      return v && r4(...v);
    };
    for (const k of KINS) {
      const h = (...l: string[]): number[] | null => last(heid(k, ...l, 'L X+10 F500'));
      expect(h('PLANE EULER EULPR+90 EULNU+30 EULROT+15 TURN'), k).toEqual(r4(0.5, 0, c(30)));
      expect(h('PLANE VECTOR BX+1 BY+0 BZ+0 NX+0 NY-1 NZ+1 TURN'), k).toEqual(r4(0, -s(45), s(45)));
      expect(h('PLANE POINTS P1X+0 P1Y+0 P1Z+0 P2X+1 P2Y+0 P2Z+0 P3X+0 P3Y+1 P3Z+1 MOVE DIST10 F500'), k).toEqual(r4(0, -s(45), s(45)));
      expect(h('PLANE SPATIAL SPA+30 SPB+0 SPC+0 TURN', 'PLANE RELATIV SPA+15 TURN'), k).toEqual(r4(0, -s(45), s(45)));
      expect(h('CYCL DEF 19.0 WORKING PLANE', 'CYCL DEF 19.1 A+30 B+0 C+0', 'L A+Q120 C+Q122 R0 FMAX'), k).toEqual(N30);
      // 이 사이클이 축까지 돌리는지는 기계 설정이라, 맞추는 블록이 없으면 구조를 고르지 않은 때는 전과 같다(자료 없음)
      expect('dirs' in heid(undefined, 'CYCL DEF 19.0 WORKING PLANE', 'CYCL DEF 19.1 A+30 B+0 C+0', 'L X+10 F500')).toBe(false);
      const iso = view('a.i', ['%A G71 *', 'N10 T1 G17 S1000*', 'N20 G00 G90 X+0 Y+0 Z+0 M3*', 'N30 PLANE SPATIAL SPA+30 SPB+0 SPC+0 STAY*', 'N40 G01 F2000 A+Q120 C+Q122*', 'N50 G01 X+10*', 'N99999999 %A G71 *'].join('\n'), k);
      expect(last(iso), k).toEqual(N30);
      const back = view('a.i', ['%A G71 *', 'N10 T1 G17 S1000*', 'N20 G00 G90 X+0 Y+0 Z+0 M3*', 'N30 PLANE SPATIAL SPA+30 SPB+0 SPC+0 TURN*', 'N40 G01 X+10 F500*', 'N50 PLANE RESET STAY*', 'N60 G00 A+0 B+0 C+0*', 'N70 G01 X+20*', 'N99999999 %A G71 *'].join('\n'), k);
      expect(last(back), k).toEqual(UP);
    }
  });
});

/** 따로 쓴 행렬 */
type M3 = number[][];
const rot = (axis: number, deg: number): M3 => {
  const [C, S] = [c(deg), s(deg)];
  return [[[1, 0, 0], [0, C, -S], [0, S, C]], [[C, 0, S], [0, 1, 0], [-S, 0, C]], [[C, -S, 0], [S, C, 0], [0, 0, 1]]][axis]!;
};
const mul = (a: M3, b: M3): M3 => a.map((r) => [0, 1, 2].map((j) => r[0]! * b[0]![j]! + r[1]! * b[1]![j]! + r[2]! * b[2]![j]!));

describe('무작위 견줌(작게)', () => {
  let seed = 580;
  const rnd = (n: number): number => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) >>> 12) % n;
  const pick = <T,>(...v: T[]): T => v[rnd(v.length)]!;

  it('네 방언에서 평면·맞춤·끄기·끝점 제어·0도 복귀·C만 돌기·벡터가 섞인 프로그램: 블록마다 따라간 상태와 같고, 구조를 고르든 아니든 같다', () => {
    const near = (a: readonly number[], b: readonly number[]): boolean => a.every((v, i) => Math.abs(v - b[i]!) < 1e-6);
    const tally = new Map<Make, number[]>([[fanuc, [0, 0, 0]], [sinu, [0, 0, 0]], [heid, [0, 0, 0]], [haas, [0, 0, 0]]]);
    for (let run = 0; run < 80; run++) {
      const make = [fanuc, sinu, heid, haas][run % 4]!;
      const count = tally.get(make)!;
      const lines: string[] = [];
      /** 줄마다 [가운데, 끝]의 방향(모르면 null) */
      const want: [number, readonly number[] | null, readonly number[] | null][] = [];
      // 상태: 공구의 실제 방향(모르면 null)과 벡터로 정했는지, 켜진 평면, 끝점 제어
      let tool: readonly number[] | null = UP;
      let vec = false;
      let plane: M3 | null = null;
      let frame: M3 = rot(0, 0);
      let tcp = false;
      const z = (m: M3): number[] => m.map((r) => r[2]!);
      const now = (): readonly number[] | null => (tool && (vec || tcp || near(tool, UP) || (plane && near(tool, z(plane)))) ? tool : null);
      let x = 0;
      const move = (word = '', swing: (() => void) | null = null): void => {
        x += 10;
        lines.push(make === heid ? `L X+${x}${word} F500` : `G1 X${x}.${word} F500`);
        const was = now();
        swing?.();
        const to = now();
        // 회전축이 이동과 함께 도는 블록은 닿을 때까지 모른다(두 끝이 똑바르면 안다)
        want.push([lines.length - 1, !swing || (was && to && near(was, to)) ? to : null, to]);
      };
      for (let n = 0; n < 16; n++) {
        const [a, b, e] = [pick(-40, -15, 0, 25, 50), pick(-30, 0, 0, 20, 45), pick(0, 0, 35, 90)];
        const op = rnd(10);
        if (op === 9) {
          // C만 돌면 똑바로 선 공구는 그대로이고, 기운 공구는 어디를 보는지 모른다
          lines.push(make === heid ? 'L C+30 R0 FMAX' : make === sinu ? 'G0 C=30' : 'G0 C30.');
          if (!tool || !near(tool, UP)) [tool, vec] = [null, false];
        } else if (make === fanuc || make === haas) {
          const same = rnd(4) === 0;
          if (op <= 1) {
            lines.push(`${make === haas ? 'G268' : 'G68.2'} X1. Y2. Z3. I${e}. J${a}. K${b}.${same ? (make === haas ? ' G253' : ' G53.1') : ''}`);
            plane = mul(mul(rot(2, e), rot(0, a)), rot(2, b));
            if (same) [tool, vec] = [z(plane), false];
          } else if (op <= 3) {
            lines.push(make === haas ? 'G253' : pick('G53.1', 'G53.6 P1', 'G53.1 P0'));
            if (plane) [tool, vec] = [z(plane), false];
          } else if (op === 4) {
            lines.push(make === haas ? 'G269' : 'G69');
            plane = null;
          } else if (op === 5) {
            lines.push((tcp = !tcp) ? (make === haas ? 'G234 H1' : 'G43.4 H1') : 'G49');
          } else if (op === 6) {
            if (rnd(2)) {
              lines.push('G0 A0. B0. C0.');
              tool = UP;
            } else move(' A0. B0. C0.', () => (tool = UP));
          }
        } else if (make === sinu) {
          if (op <= 2) {
            const [add, dir] = [rnd(3) === 0, pick('1', '-1', '0', '')];
            lines.push(`CYCLE800(1,"T",${add ? 1 : 0},57,1,2,3,${a},${b},${e},0,0,0${dir && `,${dir}`})`);
            const m = mul(mul(rot(0, a), rot(1, b)), rot(2, e));
            plane = add ? mul(mul(plane ?? rot(0, 0), frame), m) : m;
            frame = rot(0, 0);
            if (dir === '') {
              if (!tool || !near(tool, UP) || !near(z(plane), UP)) [tool, vec] = [null, false];
            } else if (dir !== '0') [tool, vec] = [z(plane), false];
          } else if (op === 3) {
            lines.push('CYCLE800()');
            plane = null;
          } else if (op === 4) {
            lines.push(`ROT Z${e}`);
            frame = rot(2, e);
          } else if (op === 5) lines.push((tcp = !tcp) ? 'TRAORI' : 'TRAFOOF');
          else if (op === 6) {
            lines.push('G0 A=0 B=0 C=0');
            [tool, vec] = [UP, false];
          } else if (op === 7) {
            const m = mul(plane ?? rot(0, 0), frame);
            const v = [3, 0, 4].map((_, i) => (m[i]![0]! * 3 + m[i]![2]! * 4) / 5);
            lines.push('G1 A3=3 B3=0 C3=4 F500');
            [tool, vec] = [v, true];
          }
        } else {
          const how = pick('TURN', 'MOVE DIST20 F500', 'STAY', 'STAY');
          if (op <= 1) {
            const more: boolean = rnd(3) === 0 && !!plane;
            lines.push(more ? `PLANE RELATIV SPA${a < 0 ? '' : '+'}${a} ${how}` : `PLANE SPATIAL SPA${a < 0 ? '' : '+'}${a} SPB${b < 0 ? '' : '+'}${b} SPC+${e} ${how}`);
            const m: M3 = more ? mul(plane!, rot(0, a)) : mul(mul(rot(2, e), rot(1, b)), rot(0, a));
            plane = m;
            if (how !== 'STAY') [tool, vec] = [z(m), false];
          } else if (op <= 3 && plane) {
            const set = z(plane);
            // 이미 그 평면에 맞춘 공구는 돌지 않는다
            const stay = !vec && !!tool && near(tool, set);
            if (rnd(2)) move(' A+Q120 C+Q122', stay ? null : () => ([tool, vec] = [set, false]));
            else {
              lines.push('L A+Q120 C+Q122 R0 FMAX');
              [tool, vec] = [set, false];
            }
          } else if (op === 4) {
            lines.push(`PLANE RESET ${how}`);
            plane = null;
            if (how !== 'STAY') [tool, vec] = [UP, false];
          } else if (op === 5) {
            if (tcp) {
              move(' M129');
              tcp = false;
            } else {
              tcp = true;
              move(' M128');
            }
          } else if (op === 6) {
            lines.push('L A+0 B+0 C+0 R0 FMAX');
            [tool, vec] = [UP, false];
          }
        }
        move();
      }
      const text = lines.join('\n');
      const all = KINS.map((k) => make(k, ...lines));
      const tilted = want.some(([, , e]) => e && !near(e, UP));
      all.forEach((nc, q) => expect(!!nc.dirs || !tilted, `${KINS[q]}\n${text}`).toBe(true));
      for (const [l, mid, end] of want)
        for (const [q, nc] of all.entries()) {
          if (!nc.dirs) continue;
          const i = of(make, nc, l);
          for (const [f, w] of [[0.5, mid], [1, end]] as const) {
            const got = dirAt(nc.dirs, nc.timeline, i, f);
            count[!w ? 2 : near(w, UP) ? 1 : 0]!++;
            if (!w) expect(got, `${KINS[q]}\n${text}\n줄 ${l} f${f}`).toBeNull();
            else w.forEach((v, j) => expect(got?.[j], `${KINS[q]}\n${text}\n줄 ${l} f${f}`).toBeCloseTo(v, 5));
          }
        }
    }
    // 비어 있지 않다: 방언마다 기운 자리·똑바른 자리·모르는 자리를 모두 넉넉히 견줬다
    for (const [, n] of tally) expect(n.every((v) => v > 100), n.join()).toBe(true);
  });
});

describe('함께 쓰는 곳', () => {
  it('방향 선이 법선으로 나오고, 깎기는 똑바로 선 이동만 하고 기운 이동 수와 첫 줄을 말한다(581차)', () => {
    const text = FAN('G1 X30. F500', 'G68.2 X0. Y0. Z0. I0. J30. K0.', 'G53.1', 'X0.', 'Y40.', 'G69');
    const lines = loadNcFile('a.nc', text).scene.lines.find((l) => l.id === 'tool-dir')!;
    const p = [...lines.positions.slice(-6)];
    const v = [0, 1, 2].map((q) => p[q + 3]! - p[q]!);
    expect(r4(...v.map((q) => q / Math.hypot(...(v as [number, number, number]))))).toEqual(N30);
    const nc = view('a.nc', text);
    expect(tiltedCuts(nc.dirs!, nc.moves)).toEqual({ count: 2, first: of(fanuc, nc, 3), unknown: -1 });
    const why = (n: NcPayload, t: string): ReturnType<typeof simBlocker> => simBlocker({ kind: 'gcode', lathe: false, rotaryAxes: false, text: t, hasCut: true, dirs: n.dirs!, moves: n.moves });
    expect([why(nc, text), faceMoves(nc.moves, nc.faces!, 0).skip]).toEqual([null, { count: 2, move: of(fanuc, nc, 3), line: 9 }]);
    const only = FAN('G68.2 X0. Y0. Z0. I0. J30. K0.', 'G53.1', 'G1 X30. F500', 'Y40.', 'G69');
    expect(why(view('a.nc', only), only)).toEqual({ code: 'tilt', token: 'G68.2', line: 6, tilted: 2 });
  });

  it('견주기: 같은 자리를 깎아도 G53.1이 빠졌으면 다르고, STAY + Q와 TURN은 같다', () => {
    const run = (a: NcPayload, b: NcPayload): PathCompare => {
      const g = comparePaths(a, b);
      for (;;) {
        const r = g.next();
        if (r.done) return r.value;
      }
    };
    const f = (...l: string[]): NcPayload => view('a.nc', FAN('G68.2 X0. Y0. Z0. I0. J30. K0.', ...l, 'G1 X20. F500', 'Y5.'), undefined, true);
    const cut = run(f('G53.1'), f());
    expect([cut.count > 0, turnText(cut, 0, cut.a.n - 1, true), turnText(cut, 1, cut.b.n - 1, true)]).toEqual([true, '(0, -0.5, 0.866)', '(0, 0, 1)']);
    expect(run(f('G53.1'), f('G53.6')).count).toBe(0);
    const h = (...l: string[]): NcPayload => view('a.h', ['0 BEGIN PGM A MM', '1 TOOL CALL 1 Z S1000', '2 L X+0 Y+0 Z+0 R0 FMAX M3', ...l, '8 L X+20 F500', '9 END PGM A MM'].join('\n'), undefined, true);
    expect(run(h('PLANE SPATIAL SPA+30 SPB+0 SPC+0 TURN'), h('PLANE SPATIAL SPA+30 SPB+0 SPC+0 STAY', 'L A+Q120 C+Q122 R0 FMAX')).count).toBe(0);
  });

  it('기울인 평면이 없는 프로그램의 자료는 그대로다: 평면 없는 G53.1·M128·CYCLE800()·PLANE RESET은 아무것도 적지 않고, 벡터만 적은 자료에는 상태가 없다', () => {
    expect('dirs' in fanuc(undefined, 'G69', 'G53.1', 'G43.4 H1', 'G1 X10. F500', 'G69')).toBe(false);
    expect('dirs' in sinu(undefined, 'CYCLE800()', 'TRAORI', 'G1 X10 F500')).toBe(false);
    expect('dirs' in heid(undefined, 'PLANE RESET TURN', 'L X+10 F500 M128', 'PLANE RESET STAY', 'FUNCTION RESET TCPM', 'L X+20')).toBe(false);
    expect(heid(undefined, 'FUNCTION TCPM F TCP AXIS POS PATHCTRL AXIS').warnItems.map((w) => w.text)).toContain('FUNCTION 블록은 지원하지 않음');
    expect(Object.keys(sinu(undefined, 'TRAORI', 'G1 X10 A3=1 C3=1 F500', 'TRAFOOF', 'X20').dirs!)).toEqual(['count', 'move', 'end', 'dir']);
    // Q120은 평면이 없으면 전처럼 그냥 변수다
    expect('dirs' in heid(undefined, 'Q120 = 30', 'L A+Q120 C+0 FMAX', 'L X+10 F500')).toBe(false);
  });

  it('평면의 법선: 배율은 길이 1로, 거울이 든 변환은 모른다', () => {
    expect(planeNormal([2, 0, 0, 0, 2 * c(30), -1, 0, 1, 2 * c(30)]).map((v) => +v.toFixed(4) || 0)).toEqual(N30);
    expect(planeNormal([1, 0, 0, 0, 1, 0, 0, 0, -1])).toEqual([0, 0, 0]);
  });
});
