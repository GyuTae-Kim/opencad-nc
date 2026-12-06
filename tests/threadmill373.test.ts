/**
 * Heidenhain 바깥 나사 밀링 사이클 267(OUTSIDE THREAD MILLING)(373차) — HEIDENHAIN iTNC 530 사이클 프로그래밍 설명서
 * (SW 60642x-04 SP8, 문서 670388-25) 4.10절 132~135쪽대로:
 * 132쪽 차례 — ① 공구 축으로 급속 윗면 위 안전 거리 / 앞면 카운터싱킹: ② 기둥 가운데에서 첫 축으로 시작점(나사 반지름·공구 반지름·피치로 정함)
 * ③ 위치 잡기 이송(Q253)으로 앞면 깊이(Q358) ④ 반원으로 앞면 거리(Q359)에 → 카운터싱킹 이송(Q254)으로 원 ⑤ 반원으로 시작점 /
 * 나사: ⑥ 앞면이 없었으면 시작점으로 ⑦ Q253으로 시작 면(피치 부호·Q351·Q355로 정함) ⑧ 접선 나선으로 나사 지름에 ⑨ Q355대로 나선
 * ⑩ 접선으로 나와 작업 평면의 시작점 / ⑪ 급속으로 2차 안전 거리 /
 * 133쪽 — Q359는 기둥 가운데에서 공구 중심까지(보정 없는 값), 가공 방향은 나사 깊이 → 앞면 깊이 차례로 부호가 정함, 깊이를 0으로 두면 그 단계는 하지 않음 /
 * 134쪽 — Q355: 0 = 나선 하나로 나사 깊이, 1 = 나사 길이 전체를 이어진 나선, >1 = 접근·이탈이 있는 나선 여럿(사이에 Q355 × 피치) /
 * 135쪽 — 매개변수와 예(아래 C267의 기본값이 그 예의 값) / 115쪽 표 — 바깥 나사: 오른 나사 하향·왼 나사 상향은 Z−, 오른 나사 상향·왼 나사 하향은 Z+.
 * 정해 그린 것(설명서에 셈이 없음): 나선 원 반지름 = Q335/2 + 공구 반지름, 시작점 = 그 밖으로 피치만큼(첫 축 + 쪽),
 * 접근·이탈은 시작점과 나선 끝점을 지름으로 하는 반원(피치/4 — 262 길(368차) 꼴, 밖에서 들어오므로 나선과 반대 돌기),
 * 하향은 기둥 둘레 시계, Q355 = 1이면 이탈 뒤 시작점 반지름 둘레 짧은 호로 시작점.
 * 모두 직접 만든 작은 합성 프로그램
 */
import { describe, expect, it } from 'vitest';
import { translate } from '../site/i18n.mjs';
import { parseHeidenhain } from '../src/heidenhain';
import { FLAG_CYCLE, MOVE_ARC, MOVE_KIND_NAMES, MOVE_RAPID, moveEnd, type NcProgram } from '../src/model';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
type Opt = { dia?: number; pitch?: number; depth?: number; per?: number; climb?: number; front?: number; offset?: number; fin?: number };
const C267 = (o: Opt = {}): string =>
  `CYCL DEF 267 OUTSIDE THREAD MLLNG ~\n Q335=${o.dia ?? 10} ;NOMINAL DIAMETER ~\n Q239=${o.pitch ?? 1.5} ;PITCH ~\n Q201=${o.depth ?? -20} ;DEPTH OF THREAD ~\n` +
  ` Q355=${o.per ?? 0} ;THREADS PER STEP ~\n Q253=750 ;F PRE-POSITIONING ~\n Q351=${o.climb ?? 1} ;CLIMB OR UP-CUT ~\n Q200=2 ;SET-UP CLEARANCE ~\n` +
  ` Q358=${o.front ?? 0} ;DEPTH AT FRONT ~\n Q359=${o.offset ?? 0} ;OFFSET AT FRONT ~\n Q203=+30 ;SURFACE COORDINATE ~\n Q204=50 ;2ND SET-UP CLEARANCE ~\n` +
  ` Q254=150 ;F COUNTERSINKING ~\n Q207=500 ;FEED RATE FOR MILLING ~\n Q512=${o.fin ?? 50} ;FEED RATE FOR APPROACH`;
const mir = (m: string): string => (m ? `3 CYCL DEF 8.0 MIRROR IMAGE\n3 CYCL DEF 8.1 ${m}\n` : '');
const prog = (cyc: string, o: { tool?: number; mirror?: string; pre?: string } = {}): NcProgram =>
  parseHeidenhain(`0 BEGIN PGM STUD MM
1 TOOL DEF 1 L+0 R+${o.tool ?? 3}
2 TOOL CALL 1 Z S3000 F500
${mir(o.mirror ?? '')}${o.pre ?? ''}4 L X+10 Y+20 Z+100 R0 FMAX
5 ${cyc}
6 CYCL CALL
7 L Z+100 FMAX
8 END PGM STUD MM
`);
/** 사이클이 만든 이동(사이클 하나만 부름): [꼴, 끝점 xyz, 이송(급속은 'FMAX')(, 원호면 중심 xy·중심각)] */
const callMoves = (p: NcProgram): (string | number)[][] => {
  const m = p.moves;
  const out: (string | number)[][] = [];
  for (let i = 0; i < m.count; i++) {
    if (!(m.flags[i]! & FLAG_CYCLE)) continue;
    const row: (string | number)[] = [MOVE_KIND_NAMES[m.kind[i]!]!, ...moveEnd(m, i).map(r3), m.kind[i] === MOVE_RAPID ? 'FMAX' : r3(m.feed[i]!)];
    if (m.kind[i] === MOVE_ARC) {
      const k = m.arc[i]!;
      row.push(r3(p.arcs.center[k * 3]!), r3(p.arcs.center[k * 3 + 1]!), r3(p.arcs.sweep[k]!));
    }
    out.push(row);
  }
  return out;
};
const bare = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''));
const PI = r3(Math.PI);
const TURN = r3(2 * Math.PI);
const SAFE = ['rapid', 10, 20, 32, 'FMAX'];
// 시작점: 기둥 가운데 (10, 20)에서 첫 축 + 쪽으로 나선 원 반지름 10/2 + 3 = 8에 피치 1.5를 더한 9.5
const START = ['rapid', 19.5, 20, 32, 'FMAX'];
// 끝: 시작점에서 급속으로 2차 안전 거리 30 + 50 → 기둥 가운데 위
const END = [
  ['rapid', 19.5, 20, 80, 'FMAX'],
  ['rapid', 10, 20, 80, 'FMAX'],
];
// 설명서 예(오른 나사·하향 → Z−): Q253으로 골 10 위 피치 + 피치/4 = 11.875 → 접근 반원(반시계, Q512)으로 나사 지름(반지름 8)에 →
// 시계 나선 한 바퀴로 골 10 → 이탈 반원(반시계)으로 시작점(피치/4 아래 9.625)
const THREAD_DOWN = [
  ['feed', 19.5, 20, 11.875, 750],
  ['arc', 18, 20, 11.5, 50, 18.75, 20, PI],
  ['arc', 18, 20, 10, 500, 10, 20, -TURN],
  ['arc', 19.5, 20, 9.625, 500, 18.75, 20, PI],
];
// 앞면 원(Q358 = −1 → 높이 29, Q359 = 7.5): 시작점에서 반원(반지름 9.5 → 7.5, 나선과 같은 시계 원에 접선) → 한 바퀴 → 반원으로 시작점, Q254 = 150
const RING = [
  ['arc', 17.5, 20, 29, 150, 18.5, 20, PI],
  ['arc', 17.5, 20, 29, 150, 10, 20, -TURN],
  ['arc', 19.5, 20, 29, 150, 18.5, 20, PI],
];

describe('Heidenhain 바깥 나사 밀링 267(iTNC 530 사이클 설명서 4.10절)', () => {
  it('설명서 예(135쪽 — Q355 = 0·앞면 깊이 0): 안전 거리 → 시작점 → Q253으로 시작 면 → 접선 나선(Q512) → 나선 한 바퀴 → 접선으로 시작점 → 2차 안전 거리', () => {
    const p = prog(C267());
    expect(p.warnings).toEqual([]);
    expect(callMoves(p)).toEqual([SAFE, START, ...THREAD_DOWN, ...END]);
  });

  it('앞면 카운터싱킹(132쪽 2~6): 시작점에서 Q253으로 앞면 깊이 → 반원으로 Q359 → Q254 원 → 반원으로 시작점 → 나사', () => {
    const p = prog(C267({ front: -1, offset: 7.5 }));
    expect(p.warnings).toEqual([]);
    expect(callMoves(p)).toEqual([SAFE, START, ['feed', 19.5, 20, 29, 750], ...RING, ...THREAD_DOWN, ...END]);
  });

  it('115쪽 표(바깥 나사 — 안 나사와 반대): 오른+ 하향·왼− 상향은 Z−, 오른+ 상향·왼− 하향은 Z+ · 하향은 기둥 둘레 시계', () => {
    const rows: [number, number, number, number, number][] = [
      // [Q239, Q351, 나선 시작 높이, 나선 끝 높이, 나선 중심각]
      [1.5, 1, 11.5, 10, -TURN],
      [-1.5, -1, 11.5, 10, TURN],
      [1.5, -1, 10, 11.5, TURN],
      [-1.5, 1, 10, 11.5, -TURN],
    ];
    for (const [pitch, climb, z0, z1, sweep] of rows) {
      const p = prog(C267({ pitch, climb }));
      const m = callMoves(p);
      const tag = `Q239=${pitch} Q351=${climb}`;
      expect(p.warnings, tag).toEqual([]);
      expect(m[3]!.slice(0, 4), tag).toEqual(['arc', 18, 20, z0]);
      expect(m[4], tag).toEqual(['arc', 18, 20, z1, 500, 10, 20, sweep]);
      // 접근·이탈 반원은 나선과 반대 돌기(밖에서 들어와 접선이 이어짐)
      expect(m[3]![7], tag).toBe(-Math.sign(sweep) * PI);
      expect(m[5]![7], tag).toBe(-Math.sign(sweep) * PI);
    }
    // 오른 나사 상향(Z+): 골 아래 피치/4에서 시작해 반시계로 올라감
    expect(callMoves(prog(C267({ climb: -1 })))).toEqual([
      SAFE,
      START,
      ['feed', 19.5, 20, 9.625, 750],
      ['arc', 18, 20, 10, 50, 18.75, 20, -PI],
      ['arc', 18, 20, 11.5, 500, 10, 20, TURN],
      ['arc', 19.5, 20, 11.875, 500, 18.75, 20, -PI],
      ...END,
    ]);
  });

  it('Q355 = 1(134쪽 — 이어진 나선): 윗면에서 골까지 한 줄(13⅓바퀴) → 이탈 반원 → 시작점 반지름 둘레 짧은 호로 시작점', () => {
    const p = prog(C267({ per: 1 }));
    expect(p.warnings).toEqual([]);
    // 끝 각 −13⅓바퀴 ≡ −120°: 나선 끝 (10 − 4, 20 − 6.928) · 이탈 반원 중심 반지름 8.75 · 끝 반지름 9.5 · 돌아오는 호 +120°
    expect(callMoves(p)).toEqual([
      SAFE,
      START,
      ['feed', 19.5, 20, 30.375, 750],
      ['arc', 18, 20, 30, 50, 18.75, 20, PI],
      ['arc', 6, 13.072, 10, 500, 10, 20, r3((-2 * Math.PI * 20) / 1.5)],
      ['arc', 5.25, 11.773, 9.625, 500, 5.625, 12.422, PI],
      ['arc', 19.5, 20, 9.625, 500, 10, 20, r3((2 * Math.PI) / 3)],
      ...END,
    ]);
  });

  it('Q355 > 1(134쪽 — 나선 여럿): 접근·이탈이 있는 한 바퀴 나선을 Q355 × 피치씩 옮겨 가며, 사이마다 시작점에서 Q253', () => {
    const p = prog(C267({ per: 2, depth: -4.5 }));
    expect(p.warnings).toEqual([]);
    expect(callMoves(p)).toEqual([
      SAFE,
      START,
      ['feed', 19.5, 20, 30.375, 750],
      ['arc', 18, 20, 30, 50, 18.75, 20, PI],
      ['arc', 18, 20, 28.5, 500, 10, 20, -TURN],
      ['arc', 19.5, 20, 28.125, 500, 18.75, 20, PI],
      ['feed', 19.5, 20, 27.375, 750],
      ['arc', 18, 20, 27, 50, 18.75, 20, PI],
      ['arc', 18, 20, 25.5, 500, 10, 20, -TURN],
      ['arc', 19.5, 20, 25.125, 500, 18.75, 20, PI],
      ...END,
    ]);
  });

  it('133쪽 — 깊이를 0으로 두면 그 단계는 하지 않음, 가공 방향은 Q201 → Q358 차례의 부호 · 둘 다 0이면 「깊이가 0」', () => {
    const front = prog(C267({ depth: 0, front: -1, offset: 7.5 }));
    expect(front.warnings).toEqual([]);
    expect(callMoves(front)).toEqual([SAFE, START, ['feed', 19.5, 20, 29, 750], ...RING, ...END]);
    const none = prog(C267({ depth: 0, front: 0 }));
    expect(bare(none)).toEqual(['CYCL DEF 267: 깊이가 0']);
    expect(callMoves(none)).toEqual([]);
  });

  it('Q512가 0이면 접근도 Q207 · 공구가 커도 바깥이라 그림 · 한 축 대칭이면 돌기가 바뀜(116쪽)', () => {
    const slow = callMoves(prog(C267({ fin: 0 })));
    expect(slow[3]).toEqual(['arc', 18, 20, 11.5, 500, 18.75, 20, PI]);
    const big = prog(C267(), { tool: 6 });
    expect(big.warnings).toEqual([]);
    expect(callMoves(big)[4]).toEqual(['arc', 21, 20, 10, 500, 10, 20, -TURN]);
    const base = [...prog(C267({ front: -1, offset: 7.5 })).arcs.sweep].map(r3);
    expect(base).toEqual([PI, -TURN, PI, PI, -TURN, PI]);
    for (const m of ['X', 'Y', 'X Y']) {
      const flip = m !== 'X Y';
      expect([...prog(C267({ front: -1, offset: 7.5 }), { mirror: m }).arcs.sweep].map(r3), m).toEqual(base.map((s) => (flip ? -s : s)));
    }
  });

  it('앞 사이클에서 남은 Q356·Q357·Q360·Q202(267 매개변수 아님)는 읽지 않음 · DIN/ISO G267 · G79도 같은 길', () => {
    const pre =
      '3 CYCL DEF 265 HEL. THREAD DRLG/MLG ~\n Q356=-25 ;TOTAL HOLE DEPTH ~\n Q357=0.2 ;CLEARANCE TO SIDE ~\n Q360=1 ;COUNTERSINK ~\n Q202=0.001 ;PLUNGING DEPTH\n';
    const p = prog(C267({ front: -1, offset: 7.5 }), { pre });
    expect(p.warnings).toEqual([]);
    expect(callMoves(p)).toEqual(callMoves(prog(C267({ front: -1, offset: 7.5 }))));
    const iso = parseHeidenhain(`%STUD G71 *
N10 G99 T1 L+0 R+3 *
N20 T1 G17 S3000 *
N30 G00 G40 G90 X+10 Y+20 Z+100 *
N40 G267 Q335=10 Q239=+1.5 Q201=-20 Q355=0 Q253=750 Q351=+1 Q200=2 Q358=+0 Q359=+0 Q203=+30 Q204=50 Q254=150 Q207=500 Q512=50 *
N50 G79 *
N60 G00 Z+100 *
N99999999 %STUD G71 *
`);
    expect(iso.warnings).toEqual([]);
    expect(callMoves(iso)).toEqual(callMoves(prog(C267())));
  });

  it('그리지 않는 것은 있는 경고 틀로(네 언어 번역됨): 지름 없음·피치 0', () => {
    const cases: [NcProgram, string][] = [
      [prog(C267({ dia: 0 })), 'CYCL DEF 267: Q335 값이 없어 해석하지 못함'],
      [prog(C267({ pitch: 0 })), 'CYCL DEF 267: Q239 값이 없어 해석하지 못함'],
    ];
    for (const [p, w] of cases) {
      expect(bare(p), w).toEqual([w]);
      expect(p.arcs.count, w).toBe(0);
      for (const code of ['en', 'de', 'ja', 'zh-CN']) expect(translate(w, code), `${code}: ${w}`).not.toMatch(/[가-힣]/);
    }
  });
});
