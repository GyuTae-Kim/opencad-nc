/**
 * Heidenhain 면 밀링 사이클 230(MULTIPASS MILLING)·231(RULED SURFACE)(374차) — HEIDENHAIN iTNC 530 사이클 프로그래밍 설명서
 * (SW 60642x-04 SP8, 문서 670388-25) 10.3·10.4절대로:
 * 230 — 265쪽 차례: ① 지금 자리에서 작업 평면 급속으로 시작점(공구를 반지름만큼 왼쪽으로) ② 공구 축 급속으로 안전 거리 → 절입 이송(Q206)으로 시작 높이(Q227)
 * ③ 밀링 이송(Q207)으로 끝점(시작점·길이·공구 반지름으로 셈) ④ 옆 이송(Q209)으로 다음 줄(너비와 줄 수로 셈) ⑤ 첫 축 − 방향으로 돌아옴 ⑥ 다 덮을 때까지
 * ⑦ 끝에 급속으로 안전 거리 / 266쪽 — 매개변수와 예(아래 C230의 기본값이 그 예의 값).
 * 231 — 267쪽 차례: ① 지금 자리에서 세 축 직선으로 점 1 ② 밀링 이송으로 점 2 ③ 급속으로 공구 축 + 쪽 공구 지름만큼, 그다음 점 1로 ④ 점 1에서 그 줄 높이로
 * ⑤ 점 1에서 점 4 쪽으로 세 축 함께 다음 줄 ⑥ 그 줄 끝(점 2에서 점 3 쪽) ⑦ 다 덮을 때까지 ⑧ 끝에 가장 높은 점 위로 공구 지름만큼 /
 * 268쪽 — 늘 점 1 → 2, 보정 R0 / 270쪽 — Q240은 점 1·4(2·3) 사이 줄 수, 첫 걸음은 이송 절반, 예(점 3·4가 같은 꼴).
 * 정해 그린 것(설명서에 셈이 없음): 줄은 첫 줄(둘째 축 Q226 · 231은 점 1·2)과 끝 줄(Q226 + Q219 · 점 4·3)을 넣어 Q240개로 고르게(사이 Q240 − 1),
 * Q240이 0·1이면 한 줄 / 231의 점 1로 가는 첫 이동은 급속, ④ 내려가기·⑤ 다음 줄은 Q207, 이송 절반은 첫 줄(점 1 → 2)에만.
 * 모두 직접 만든 작은 합성 프로그램
 */
import { describe, expect, it } from 'vitest';
import { translate } from '../site/i18n.mjs';
import { parseHeidenhain } from '../src/heidenhain';
import { FLAG_CYCLE, MOVE_KIND_NAMES, MOVE_RAPID, moveEnd, type NcProgram } from '../src/model';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const C230 = (o: { cuts?: number } = {}): string =>
  `CYCL DEF 230 MULTIPASS MILLING ~\n Q225=+10 ;STARTING POINT 1ST AXIS ~\n Q226=+12 ;STARTING POINT 2ND AXIS ~\n Q227=+2.5 ;STARTING POINT 3RD AXIS ~\n` +
  ` Q218=150 ;1ST SIDE LENGTH ~\n Q219=75 ;2ND SIDE LENGTH ~\n Q240=${o.cuts ?? 25} ;NUMBER OF CUTS ~\n Q206=150 ;FEED RATE FOR PLNGNG ~\n` +
  ` Q207=500 ;FEED RATE FOR MILLING ~\n Q209=200 ;STEPOVER FEED RATE ~\n Q200=2 ;SET-UP CLEARANCE`;
type Pt = [number, number, number];
const C231 = (o: { p?: [Pt, Pt, Pt, Pt]; cuts?: number } = {}): string => {
  const [a, b, c, d] = o.p ?? [
    [0, 0, 0],
    [100, 0, 0],
    [100, 50, 10],
    [0, 50, 10],
  ];
  const q = (n: number, p: Pt): string => p.map((v, i) => ` Q${n + i}=${v} ;P ~\n`).join('');
  return `CYCL DEF 231 RULED SURFACE ~\n${q(225, a)}${q(228, b)}${q(231, c)}${q(234, d)} Q240=${o.cuts ?? 3} ;NUMBER OF CUTS ~\n Q207=500 ;FEED RATE FOR MILLING`;
};
const prog = (cyc: string, o: { tool?: number; pre?: string; call?: string } = {}): NcProgram =>
  parseHeidenhain(`0 BEGIN PGM FACE MM
${o.tool === 0 ? '' : `1 TOOL DEF 1 L+0 R+${o.tool ?? 3}\n`}2 TOOL CALL 1 Z S3000 F500
${o.pre ?? ''}4 L X-20 Y-20 Z+100 R0 FMAX
5 ${cyc}
6 ${o.call ?? 'CYCL CALL'}
7 L Z+100 FMAX
8 END PGM FACE MM
`);
/** 사이클이 만든 이동: [꼴, 끝점 xyz, 이송(급속은 'FMAX')] */
const callMoves = (p: NcProgram): (string | number)[][] => {
  const m = p.moves;
  const out: (string | number)[][] = [];
  for (let i = 0; i < m.count; i++) {
    if (!(m.flags[i]! & FLAG_CYCLE)) continue;
    out.push([MOVE_KIND_NAMES[m.kind[i]!]!, ...moveEnd(m, i).map(r3), m.kind[i] === MOVE_RAPID ? 'FMAX' : r3(m.feed[i]!)]);
  }
  return out;
};
const bare = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''));
const PAT = '3 PATTERN DEF ~\n  POS1( X+10 Y+10 Z+0 ) ~\n  POS2( X+40 Y+30 Z+0 )\n';

describe('Heidenhain 면 밀링 230(MULTIPASS MILLING — iTNC 530 사이클 설명서 10.3절)', () => {
  it('265쪽 차례(Q240 = 4): 작업 평면으로 시작점(왼쪽 반지름) → 안전 거리 → Q206으로 Q227 → Q207 줄과 Q209 옆 이송 지그재그 → 안전 거리', () => {
    const p = prog(C230({ cuts: 4 }));
    expect(p.warnings).toEqual([]);
    // 시작 첫 축 10 − 3 = 7 · 끝 10 + 150 + 3 = 163 · 줄 사이 75 / 3 = 25 · 안전 거리 2.5 + 2
    expect(callMoves(p)).toEqual([
      ['rapid', 7, 12, 100, 'FMAX'],
      ['rapid', 7, 12, 4.5, 'FMAX'],
      ['feed', 7, 12, 2.5, 150],
      ['feed', 163, 12, 2.5, 500],
      ['feed', 163, 37, 2.5, 200],
      ['feed', 7, 37, 2.5, 500],
      ['feed', 7, 62, 2.5, 200],
      ['feed', 163, 62, 2.5, 500],
      ['feed', 163, 87, 2.5, 200],
      ['feed', 7, 87, 2.5, 500],
      ['rapid', 7, 87, 4.5, 'FMAX'],
    ]);
  });

  it('설명서 예(266쪽 — Q240 = 25): 줄 25·옆 이송 24, 줄 사이 75 / 24, 끝 줄은 Q226 + Q219', () => {
    const m = callMoves(prog(C230()));
    expect(m).toHaveLength(3 + 25 + 24 + 1);
    expect(m.slice(3, 6)).toEqual([
      ['feed', 163, 12, 2.5, 500],
      ['feed', 163, 15.125, 2.5, 200],
      ['feed', 7, 15.125, 2.5, 500],
    ]);
    expect(m.slice(-2)).toEqual([
      ['feed', 163, 87, 2.5, 500],
      ['rapid', 163, 87, 4.5, 'FMAX'],
    ]);
  });

  it('Q240이 0·1이면 한 줄 · 원점 이동을 더함 · DIN/ISO G230 · G79도 같은 길', () => {
    const one = [
      ['rapid', 7, 12, 100, 'FMAX'],
      ['rapid', 7, 12, 4.5, 'FMAX'],
      ['feed', 7, 12, 2.5, 150],
      ['feed', 163, 12, 2.5, 500],
      ['rapid', 163, 12, 4.5, 'FMAX'],
    ];
    expect(callMoves(prog(C230({ cuts: 1 })))).toEqual(one);
    expect(callMoves(prog(C230({ cuts: 0 })))).toEqual(one);
    const shifted = prog(C230({ cuts: 1 }), { pre: '3 CYCL DEF 7.0 DATUM SHIFT\n3 CYCL DEF 7.1 X+5\n' });
    expect(shifted.warnings).toEqual([]);
    expect(callMoves(shifted)).toEqual(one.map(([k, x, y, z, f]) => [k, (x as number) + 5, y, z, f]));
    const iso = parseHeidenhain(`%FACE G71 *
N10 G99 T1 L+0 R+3 *
N20 T1 G17 S3000 *
N30 G00 G40 G90 X-20 Y-20 Z+100 *
N40 G230 Q225=+10 Q226=+12 Q227=+2.5 Q218=150 Q219=75 Q240=4 Q206=150 Q207=500 Q209=200 Q200=2 *
N50 G79 *
N60 G00 Z+100 *
N99999999 %FACE G71 *
`);
    expect(iso.warnings).toEqual([]);
    expect(callMoves(iso)).toEqual(callMoves(prog(C230({ cuts: 4 }))));
  });
});

describe('Heidenhain 면 밀링 231(RULED SURFACE — iTNC 530 사이클 설명서 10.4절)', () => {
  it('267쪽 차례(Q240 = 3): 급속으로 점 1 → 이송 절반으로 점 2 → 지름만큼 올라 점 1 위 → 그 줄 높이 → 점 4 쪽 다음 줄 → 점 3 쪽 끝 · 끝에 가장 높은 점 위로 지름만큼', () => {
    const p = prog(C231());
    expect(p.warnings).toEqual([]);
    expect(callMoves(p)).toEqual([
      ['rapid', 0, 0, 0, 'FMAX'],
      ['feed', 100, 0, 0, 250],
      ['rapid', 100, 0, 6, 'FMAX'],
      ['rapid', 0, 0, 6, 'FMAX'],
      ['feed', 0, 0, 0, 500],
      ['feed', 0, 25, 5, 500],
      ['feed', 100, 25, 5, 500],
      ['rapid', 100, 25, 11, 'FMAX'],
      ['rapid', 0, 25, 11, 'FMAX'],
      ['feed', 0, 25, 5, 500],
      ['feed', 0, 50, 10, 500],
      ['feed', 100, 50, 10, 500],
      ['rapid', 100, 50, 16, 'FMAX'],
    ]);
  });

  it('설명서 예(270쪽 — 점 3·4가 같음, Q240 = 40): 첫 줄 점 1 → 2, 끝은 점 3 위 25 + 6', () => {
    const ex: [Pt, Pt, Pt, Pt] = [
      [0, 5, -2],
      [100, 15, 5],
      [15, 125, 25],
      [15, 125, 25],
    ];
    const p = prog(C231({ p: ex, cuts: 40 }));
    expect(p.warnings).toEqual([]);
    const m = callMoves(p);
    expect(m.slice(0, 2)).toEqual([
      ['rapid', 0, 5, -2, 'FMAX'],
      ['feed', 100, 15, 5, 250],
    ]);
    // 둘째 줄 시작: 점 1에서 점 4 쪽으로 1/39
    expect(m[5]).toEqual(['feed', r3(15 / 39), r3(5 + 120 / 39), r3(-2 + 27 / 39), 500]);
    expect(m.at(-1)).toEqual(['rapid', 15, 125, 31, 'FMAX']);
  });

  it('Q240이 0·1이면 점 1 → 2 한 줄 · 원점 이동을 더함 · DIN/ISO G231 · G79도 같은 길', () => {
    const one = [
      ['rapid', 0, 0, 0, 'FMAX'],
      ['feed', 100, 0, 0, 250],
      ['rapid', 100, 0, 16, 'FMAX'],
    ];
    expect(callMoves(prog(C231({ cuts: 1 })))).toEqual(one);
    expect(callMoves(prog(C231({ cuts: 0 })))).toEqual(one);
    const shifted = prog(C231({ cuts: 1 }), { pre: '3 CYCL DEF 7.0 DATUM SHIFT\n3 CYCL DEF 7.1 Y+5\n' });
    expect(shifted.warnings).toEqual([]);
    expect(callMoves(shifted)).toEqual(one.map(([k, x, y, z, f]) => [k, x, (y as number) + 5, z, f]));
    const iso = parseHeidenhain(`%FACE G71 *
N10 G99 T1 L+0 R+3 *
N20 T1 G17 S3000 *
N30 G00 G40 G90 X-20 Y-20 Z+100 *
N40 G231 Q225=0 Q226=0 Q227=0 Q228=100 Q229=0 Q230=0 Q231=100 Q232=50 Q233=10 Q234=0 Q235=50 Q236=10 Q240=3 Q207=500 *
N50 G79 *
N60 G00 Z+100 *
N99999999 %FACE G71 *
`);
    expect(iso.warnings).toEqual([]);
    expect(callMoves(iso)).toEqual(callMoves(prog(C231())));
  });
});

describe('230·231 — 그리지 않는 것은 있는 경고 틀로(네 언어 번역됨)', () => {
  it('CYCL CALL PAT(시작점을 따로 받는 사이클 — 232와 같게)·공구 반지름 모름(반지름 0으로 그림)', () => {
    const cases: [NcProgram, string, number][] = [
      [prog(C230({ cuts: 4 }), { pre: PAT, call: 'CYCL CALL PAT' }), 'CYCL CALL PAT: 사이클 230은(는) 가공 위치마다 부르지 않음 — 그리지 않음', 0],
      [prog(C231(), { pre: PAT, call: 'CYCL CALL PAT' }), 'CYCL CALL PAT: 사이클 231은(는) 가공 위치마다 부르지 않음 — 그리지 않음', 0],
      [prog(C230({ cuts: 1 }), { tool: 0 }), 'CYCL DEF 230: 공구 반지름을 몰라(TOOL DEF R 없음) 반지름 0으로 그림', 5],
      [prog(C231({ cuts: 1 }), { tool: 0 }), 'CYCL DEF 231: 공구 반지름을 몰라(TOOL DEF R 없음) 반지름 0으로 그림', 3],
    ];
    for (const [p, w, n] of cases) {
      expect(bare(p), w).toEqual([w]);
      expect(callMoves(p), w).toHaveLength(n);
      for (const code of ['en', 'de', 'ja', 'zh-CN']) expect(translate(w, code), `${code}: ${w}`).not.toMatch(/[가-힣]/);
    }
    // 반지름 0: 230은 시작·끝이 Q225·Q225 + Q218, 231은 끝 높이가 가장 높은 점 그대로
    expect(callMoves(prog(C230({ cuts: 1 }), { tool: 0 }))[3]).toEqual(['feed', 160, 12, 2.5, 500]);
    expect(callMoves(prog(C231({ cuts: 1 }), { tool: 0 })).at(-1)).toEqual(['rapid', 100, 0, 10, 'FMAX']);
  });
});
