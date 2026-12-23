/**
 * 578차 벡터로 적은 공구 방향(Sinumerik A3= B3= C3= · Heidenhain LN의 TX TY TZ)을 3D로 — 답을 손으로 셈한 작은 프로그램.
 * 전에는 견주기에서만 읽어 재생하는 공구가 늘 똑바로 서 있었고, TRAORI·M128이 글에 없으면 깎기가 똑바로 선 공구로 깎았다
 */
import { describe, expect, it } from 'vitest';
import { moveState, toolMarker } from '../src/app/doc-late';
import { parseForView } from '../src/app/payload';
import type { NcPayload } from '../src/app/protocol';
import { loadNcFile } from '../src/index';
import type { NcProgram } from '../src/model';
import { faceMoves } from '../src/sim/face';
import { simBlocker } from '../src/sim/setup';
import { dirAt, dirMix, tiltOf, tiltedCuts } from '../src/tooldir';

const S = Math.SQRT1_2;
const view = (name: string, text: string): NcPayload => parseForView(name, new TextEncoder().encode(text)).nc!;
/** Sinumerik: G0 X0 Y0 Z0 뒤에 줄들 */
const sinu = (...l: string[]): NcPayload => view('a.mpf', ['G17 G90 G71', 'T1 D1 M6', 'S5000 M3', 'G0 X0 Y0 Z0', ...l, 'M30'].join('\n'));
const heid = (...l: string[]): NcPayload => view('a.h', ['0 BEGIN PGM A MM', '1 TOOL CALL 1 Z S1000', '2 L X+0 Y+0 Z+0 R0 FMAX M3', ...l, '99 END PGM A MM'].join('\n'));
/** 끝점이 (x, y, z)인 이동의 번호 */
const to = (nc: NcPayload, x: number, y = 0, z = 0): number => {
  const p = nc.moves.points;
  for (let i = 0; i < nc.moves.count; i++) if (Math.hypot(p[i * 3 + 3]! - x, p[i * 3 + 4]! - y, p[i * 3 + 5]! - z) < 1e-6) return i;
  throw new Error(`이동 없음 ${x}, ${y}, ${z}`);
};
const at = (nc: NcPayload, i: number, f = 1): number[] | null => dirAt(nc.dirs!, nc.timeline, i, f)?.map((v) => +v.toFixed(4) || 0) ?? null;
const r4 = (...v: number[]): number[] => v.map((x) => +x.toFixed(4) || 0);

describe('이동마다의 공구 방향', () => {
  it('한 축으로 30도 기운 직선: 한 블록 동안 고르게 기울고, 길이가 1이 아니어도·셋째 자리로 반올림해도 같다', () => {
    const sin = (d: number): number => Math.sin((d * Math.PI) / 180);
    for (const v of ['A3=0.5 B3=0 C3=0.8660254', 'A3=1 C3=1.7320508', 'A3=50 B3=0 C3=86.60254']) {
      const nc = sinu('TRAORI', `G1 X100 F500 ${v}`, 'X200');
      const [a, b] = [to(nc, 100), to(nc, 200)];
      expect([at(nc, a - 1), at(nc, a, 0), at(nc, a, 0.5), at(nc, a), at(nc, b, 0.3)]).toEqual([[0, 0, 1], [0, 0, 1], r4(sin(15), 0, sin(75)), r4(0.5, 0, sin(60)), r4(0.5, 0, sin(60))]);
    }
    const nc = heid('3 LN X+100 Y+0 Z+0 NX+0 NY+0 NZ+1 TX+0.5 TY+0 TZ+0.866 F500 M128');
    expect(tiltOf(dirAt(nc.dirs!, nc.timeline, to(nc, 100), 0.5)!)).toBeCloseTo(15, 2);
    expect(tiltOf(dirAt(nc.dirs!, nc.timeline, to(nc, 100))!)).toBeCloseTo(30, 2);
  });

  it('원뿔을 따라 도는 벡터: 두 벡터가 놓인 평면으로 가로지르고(가운데는 45도가 아니라 35.26도), 끝에서 똑바로 돌아온다', () => {
    const nc = sinu('TRAORI', 'G1 X10 F500 A3=1 C3=1', 'X20 B3=1 C3=1', 'X30 A3=0 B3=0 C3=1', 'X40');
    const i = to(nc, 20);
    expect(at(nc, i, 0.5)).toEqual(r4(1 / Math.sqrt(6), 1 / Math.sqrt(6), 2 / Math.sqrt(6)));
    expect(tiltOf(dirAt(nc.dirs!, nc.timeline, i, 0.5)!)).toBeCloseTo(35.2644, 3);
    expect([at(nc, i), at(nc, to(nc, 30)), at(nc, to(nc, 40), 0)]).toEqual([r4(0, S, S), [0, 0, 1], [0, 0, 1]]);
  });

  it('돌린 좌표계(ROT·AROT·SCALE·CYCL DEF 10·PLANE) 안의 벡터는 좌표처럼 돌고, 옮기기만 하면(TRANS) 그대로다', () => {
    const last = (nc: NcPayload): number[] | null => at(nc, nc.moves.count - 1);
    expect(last(sinu('TRANS X5 Y7 Z9', 'G1 X10 F500 A3=1 C3=1'))).toEqual(r4(S, 0, S));
    expect(last(sinu('ROT Z90', 'G1 X10 F500 A3=1 C3=1'))).toEqual(r4(0, S, S));
    // X 둘레로 90도 기운 평면의 +Z는 화면의 −Y
    expect(last(sinu('ROT X90', 'G1 X10 F500 A3=0 B3=0 C3=1'))).toEqual([0, -1, 0]);
    expect(last(sinu('SCALE X2 Y2 Z2', 'G1 X10 F500 A3=1 C3=1'))).toEqual(r4(S, 0, S));
    const ln = '4 LN X+10 Y+0 Z+0 NX+0 NY+0 NZ+1 TX+0 TY+0 TZ+1 F500 M128';
    expect(last(heid('3 CYCL DEF 10.0 ROTATION', 'CYCL DEF 10.1 ROT+90', ln.replace('TX+0', 'TX+1')))).toEqual(r4(0, S, S));
    expect(last(heid('3 PLANE SPATIAL SPA+0 SPB+30 SPC+0 STAY', ln))).toEqual(r4(0.5, 0, Math.sqrt(0.75)));
  });

  it('앞뒤가 정반대인 두 방향(반올림 어긋남까지)은 도는 평면을 정할 수 없어 끝까지 앞 방향, 179도는 그 평면으로 돈다', () => {
    expect([0, 0.5, 0.999, 1].map((t) => dirMix([0, 0, 1], [0, 0, -1], t))).toEqual([[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, -1]]);
    expect(dirMix([0, 0, 1], [0.001, 0, -1], 0.5)).toEqual([0, 0, 1]);
    const a = (179 * Math.PI) / 180;
    expect(tiltOf(dirMix([0, 0, 1], [Math.sin(a), 0, Math.cos(a)], 0.5))).toBeCloseTo(89.5, 6);
    expect(dirMix([S, 0, S], [S, 0, S], 0.5)).toEqual([S, 0, S]);
  });

  it('한 블록이 이동 여럿이면(모서리 다듬기) 블록 전체로 나누고, 이동이 없는 블록은 제자리에서 돈다', () => {
    // 앞 블록 X10의 둥근 모서리(R2)는 X10 Y10 블록을 넣을 때 먼저 들어간다 — 기우는 것은 그 뒤 직선 8 mm에서
    const nc = sinu('TRAORI', 'G1 X10 F500 RND=2', 'Y10 A3=1 C3=1', 'X20');
    const i = to(nc, 10, 10);
    expect([at(nc, i - 1), at(nc, i, 0), at(nc, i)]).toEqual([[0, 0, 1], [0, 0, 1], r4(S, 0, S)]);
    expect(tiltOf(dirAt(nc.dirs!, nc.timeline, i, 0.5)!)).toBeCloseTo(22.5, 3);
    const still = sinu('TRAORI', 'G1 X10 F500', 'A3=1 C3=1', 'X20');
    expect([at(still, to(still, 10)), at(still, to(still, 20), 0)]).toEqual([[0, 0, 1], r4(S, 0, S)]);
  });

  it('회전축 각을 적으면: A·B가 0도면 똑바로, 아니면 기계 구조를 몰라 방향을 모른다. C만 돌면 똑바로 선 공구는 그대로', () => {
    const nc = sinu('A=30', 'TRAORI', 'G1 X10 F500 A3=1 C3=1', 'X20', 'TRAFOOF', 'G0 X30 A=0 C=0', 'X40 C=90', 'X50 B=20', 'X60 B=0');
    // 벡터 앞의 A30은 모르는 방향이라 첫 벡터로 돌지 않고 바로 선다
    expect([10, 20, 30, 40, 50, 60].map((x) => at(nc, to(nc, x)))).toEqual([r4(S, 0, S), r4(S, 0, S), [0, 0, 1], [0, 0, 1], null, [0, 0, 1]]);
    expect([at(nc, to(nc, 10), 0), at(nc, to(nc, 30), 0)]).toEqual([r4(S, 0, S), r4(S, 0, S)]);
    // 벡터 앞에서 기울였다 돌아온 프로그램: 기운 동안만 모르고, 그 앞뒤는 똑바로 서 있었다
    const before = sinu('G1 X10 F500', 'X20 A=40', 'X30', 'X40 A=0', 'X50', 'X60 A3=1 C3=1');
    expect([10, 20, 30, 40, 50, 60].map((x) => at(before, to(before, x)))).toEqual([[0, 0, 1], null, null, [0, 0, 1], [0, 0, 1], r4(S, 0, S)]);
    expect(tiltedCuts(before.dirs!, before.moves).unknown).toBe(to(before, 20));
    const h = heid('3 L A+0 C+0 FMAX', '4 LN X+10 Y+0 Z+0 TX+1 TY+0 TZ+1 F500 M128', '5 L X+20 C+30', '6 L X+30 A+0 C+0');
    expect([at(h, to(h, 10), 0), at(h, to(h, 20)), at(h, to(h, 30))]).toEqual([[0, 0, 1], null, [0, 0, 1]]);
  });

  it('벡터가 없거나 길이가 없거나 하나뿐이면 방향이 없다(자료·장면·표시가 그대로, 하나뿐인 것은 전처럼 알린다)', () => {
    const plain = sinu('G1 X10 F500');
    expect('dirs' in plain).toBe(false);
    expect(toolMarker(plain, 1, false)).toEqual({ kind: 'cone' });
    for (const v of ['A3=0 B3=0 C3=0', 'C3=90']) {
      const nc = sinu(`G1 X10 F500 ${v}`);
      expect('dirs' in nc).toBe(false);
      expect(nc.warnItems.map((w) => w.text)).toContain("Siemens 낱말 'C3'은(는) 무시함");
    }
    expect(sinu('G1 X10 F500 A3=1 C3=1').warnItems).toEqual([]);
    expect('dirs' in heid('3 LN X+10 Y+0 Z+0 NX+0 NY+0 NZ+1 F500')).toBe(false);
  });
});

describe('화면에 보이는 것', () => {
  const scene = (name: string, text: string) => loadNcFile(name, text).scene;
  const mpf = (...l: string[]): string => ['G17 G90 G71', 'T1 D1 M6', 'S5000 M3', 'G0 X0 Y0 Z0', ...l, 'M30'].join('\n');
  const ticks = (text: string) => scene('a.mpf', text).lines.find((l) => l.id === 'tool-dir');

  it('방향 선: 절삭 길을 고른 간격으로 나눠 공구 끝에서 자루 쪽으로, 급속에는 없고 화면 맞춤에서 뺀다', () => {
    const l = ticks(mpf('G1 X60 F500 A3=1 C3=1', 'G0 Z50', 'G0 X0 Y80 Z0', 'G1 X60'))!;
    const n = l.segmentIds!.length;
    const base = Array.from({ length: n }, (_, i) => [...l.positions.slice(i * 6, i * 6 + 3)]);
    const line = Array.from({ length: n }, (_, i) => [...l.positions.slice(i * 6 + 3, i * 6 + 6)].map((v, k) => v - base[i]![k]!));
    // 절삭 60 + 60, 범위 60 × 80(대각선 100) → 120 / 100 × 24 ≒ 29칸
    expect([n, l.fit, l.group]).toEqual([30, false, '공구 축 방향']);
    const gone = base.map(([x, y]) => (y! > 40 ? 60 : 0) + x!);
    gone.forEach((g, i) => expect(g).toBeCloseTo((120 / 29) * i, 3));
    // 첫 선은 똑바로, 둘째 길은 45도로 7 mm
    expect(line[0]!.map((v) => +v.toFixed(3))).toEqual([0, 0, 7]);
    expect(line.at(-1)!.map((v) => +v.toFixed(3))).toEqual([4.95, 0, 4.95]);
    expect(base.every(([, , z]) => z === 0)).toBe(true);
  });

  it('원호 위의 방향 선은 호 위에 있고 호를 지나는 동안 고르게 기운다, 길이 많아도 241개까지', () => {
    const l = ticks(mpf('G1 X10 F500 A3=0 B3=0 C3=1', 'G3 X-10 I-10 J0 A3=1 C3=1', 'G1 X-10 Y0'))!;
    let seen = 0;
    for (let i = 0; i < l.segmentIds!.length; i++) {
      const [x, y, z, a, b, c] = [...l.positions.slice(i * 6, i * 6 + 6)] as [number, number, number, number, number, number];
      if (y < 1e-6) continue;
      seen++;
      expect(Math.hypot(x, y)).toBeCloseTo(10, 4);
      const tilt = tiltOf([a - x, b - y, c - z]);
      expect(tilt).toBeCloseTo((Math.atan2(y, x) / Math.PI) * 45, 2);
    }
    expect(seen).toBeGreaterThan(20);
    const rows = Array.from({ length: 40 }, (_, i) => `G1 X${i % 2 ? 0 : 60} F500\nY${i + 1}`);
    expect(ticks(mpf('G1 X1 F500 A3=1 C3=1', ...rows))!.segmentIds!.length).toBe(241);
    expect(ticks(mpf(...rows))).toBeUndefined();
  });

  it('원점에서 먼 프로그램의 방향 선도 다른 길처럼 묶음 원점 기준이다', () => {
    const l = ticks(mpf('G0 X100000', 'G1 X100060 F500 A3=1 C3=1'))!;
    const far = scene('a.mpf', mpf('G0 X100000', 'G1 X100060 F500 A3=1 C3=1')).lines.find((q) => q.id === 'nc-cut-1')!;
    expect(l.origin).toEqual(far.origin);
    expect(l.positions[0]! + l.origin![0]).toBeCloseTo(100000, 2);
  });

  it('재생 표시의 축과 상태 줄의 기운 각은 그 자리의 것이다', () => {
    const nc = sinu('G1 X100 F500 A3=0.5 B3=0 C3=0.8660254', 'X200 B=20');
    const i = to(nc, 100);
    expect(toolMarker(nc, i, false, 0).axis).toEqual([0, 0, 1]);
    expect(tiltOf(toolMarker(nc, i, false, 1).axis!)).toBeCloseTo(30, 4);
    expect([moveState(nc, i, 'mm')!.motion, moveState(nc, i, 'mm', 0.5)!.motion].map((t) => t.split(' · ')[1])).toEqual(['공구 기움 30° (0.5, 0, 0.866)', '공구 기움 15° (0.259, 0, 0.966)']);
    // 각만 적은 이동은 방향을 모른다(전처럼 똑바로 선 표시)
    expect(toolMarker(nc, to(nc, 200), false)).toEqual({ kind: 'cone' });
    expect(moveState(nc, to(nc, 200), 'mm')!.motion).toContain('공구 축 방향 모름');
  });
});

describe('깎기는 똑바로 선 공구로만 셈한다', () => {
  const block = (nc: NcPayload, text: string | null = null) => simBlocker({ kind: nc.kind, lathe: false, rotaryAxes: false, text, hasCut: true, ...(nc.dirs ? { dirs: nc.dirs } : {}), moves: nc.moves });
  it('기운 절삭 이동뿐이면 깎지 않고 그 수와 처음 줄을 말한다(TRAORI·M128이 글에 없어도), 벡터가 모두 똑바르면 깎는다. 섞였으면 똑바로 선 것만(581차)', () => {
    const tilted = sinu('G1 X10 F500 A3=0 B3=0 C3=1', 'X20 A3=1 C3=1', 'X30', 'X40 A3=0 B3=0 C3=1', 'X50', 'G0 X60 A3=1 C3=1');
    // X20(기우는 중)·X30·X40(돌아오는 중) — X50은 똑바르고 X60은 급속
    expect([block(tilted), faceMoves(tilted.moves, tilted.faces!, 0).skip]).toEqual([null, { count: 3, move: to(tilted, 20), line: 5 }]);
    const only = sinu('G1 X20 F500 A3=1 C3=1', 'X30');
    expect(block(only)).toEqual({ code: 'vector', line: 4, tilted: 2 });
    expect(block(only, 'TRAORI\n')).toEqual({ code: 'tilt', token: 'TRAORI', line: 0, tilted: 2 });
    expect(block(sinu('G1 X10 F500 A3=0 B3=0 C3=1', 'X20 A3=0.0004 B3=0 C3=1'))).toBeNull();
    expect(block(heid('3 LN X+10 Y+0 Z+0 TX+0 TY+0.5 TZ+1 F500'))).toEqual({ code: 'vector', line: 3, tilted: 1 });
    // 벡터 뒤에 기계 각으로 기운 이동은 회전축을 쓰는 프로그램이다
    expect(block(heid('3 LN X+10 Y+0 Z+0 TX+0 TY+0 TZ+1 F500', '4 L X+20 A+30'))).toEqual({ code: 'rotary', line: 4 });
    expect(tiltedCuts(tilted.dirs!, tilted.moves)).toEqual({ count: 3, first: to(tilted, 20), unknown: -1 });
  });

  it('Heidenhain에서 0도가 아닌 각으로 돌려 깎는 프로그램도 회전축을 쓴 것으로 보고 깎지 않는다(A+0·C+0만이면 깎고, M128이 있으면 그 줄을 말한다)', () => {
    const run = (...l: string[]) => {
      const text = ['0 BEGIN PGM A MM', '1 TOOL CALL 1 Z S1000', '2 L X+0 Y+0 Z+0 R0 FMAX M3', ...l, '99 END PGM A MM'].join('\n');
      const scene = loadNcFile('a.h', text).scene;
      return simBlocker({ kind: 'heidenhain', lathe: false, rotaryAxes: !!(scene.meta as { rotaryAxes?: boolean }).rotaryAxes, text, hasCut: true });
    };
    expect(run('3 L A+90 FMAX', '4 L X+10 F500')).toEqual({ code: 'rotary', line: -1 });
    expect(run('3 Q1 = 45', '4 L C+Q1 FMAX', '5 L X+10 F500')).toEqual({ code: 'rotary', line: -1 });
    expect(run('3 L A+0 C+0 FMAX', '4 L X+10 F500')).toBeNull();
    expect(run('3 L A+30 FMAX M128', '4 L X+10 F500')).toEqual({ code: 'tilt', token: 'M128', line: 3 });
  });
});

it('같은 방향이 이어지면 한 번만 적는다(고정 각 5축 — 줄마다 같은 벡터)', () => {
  const p = (loadNcFile('a.mpf', ['G71 G90', 'G1 X1 F500 A3=1 C3=1', ...Array.from({ length: 50 }, (_, i) => `X${i + 2} A3=1 C3=1`)].join('\n')).parsed as { program: NcProgram }).program;
  expect(p.dirs!.count).toBe(2);
});
