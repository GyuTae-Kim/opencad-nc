/**
 * Heidenhain 나사 드릴/밀링 사이클 264(THREAD DRILLING/MILLING)(371차) — HEIDENHAIN iTNC 530 사이클 프로그래밍 설명서
 * (SW 60642x-04 SP8, 문서 670388-25) 4.8절 124~127쪽대로:
 * 124쪽 차례 — ① 공구 축으로 급속 윗면 위 안전 거리 / 드릴: ② 절입 이송(Q206)으로 첫 절입 깊이 ③ 칩 끊기를 넣었으면 물러남 값(Q256)만큼
 * 물러나고, 없으면 급속으로 안전 거리 → 급속으로 첫 절입 깊이 위 앞 멈춤 거리(Q258) ④ 다음 절입(Q206) ⑤ 전체 구멍 깊이(Q356)까지 되풀이 /
 * 앞면 카운터싱킹: ⑥ 위치 잡기 이송(Q253)으로 앞면 깊이(Q358) ⑦ 가운데에서 반원으로 앞면 거리(Q359)만큼 나가 원 ⑧ 반원으로 구멍 가운데 /
 * 나사: ⑨ Q253으로 나사 시작 면 ⑩ 접선 나선으로 나사 지름에 — 360° 나선 ⑪ 접선으로 나와 작업 평면의 시작점 ⑫ 급속으로 2차 안전 거리 /
 * 125쪽 — 가공 방향은 나사 깊이 → 전체 구멍 깊이 → 앞면 깊이 차례로 부호가 정함, 깊이를 0으로 두면 그 단계는 하지 않음 /
 * 126쪽 — Q202가 깊이와 같거나 크면 한 번에 내려감, Q257 = 0이면 칩 끊기 없음 / 126~127쪽 매개변수와 예(아래 C264가 그 예의 값).
 * 정해 그린 것(설명서에 셈이 없음): 절입 깊이는 윗면부터, Q257은 칩 끊기 켬/끔으로만(124쪽 차례에 Q257 깊이마다 끊는 셈이 없음),
 * 칩 끊기 물러남은 급속, 드릴 이동은 드릴 사이클 꼴; 264에는 카운터싱킹 이송(Q254)이 없어 앞면 반원·원은 밀링 이송 Q207(앞 263의 Q254는 읽지 않음);
 * 나사는 262 길(368차)의 Q355 = 0 꼴(앞 262의 Q355는 읽지 않음), 돌기는 Q351(+1 반시계·−1 시계).
 * 모두 직접 만든 작은 합성 프로그램
 */
import { describe, expect, it } from 'vitest';
import { translate } from '../site/i18n.mjs';
import { parseHeidenhain } from '../src/heidenhain';
import { FLAG_CYCLE, MOVE_ARC, MOVE_KIND_NAMES, MOVE_RAPID, moveEnd, type NcProgram } from '../src/model';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
type Opt = { dia?: number; pitch?: number; depth?: number; hole?: number; climb?: number; peck?: number; stop?: number; brk?: number; back?: number; front?: number; offset?: number };
const C264 = (o: Opt = {}): string =>
  `CYCL DEF 264 THREAD DRILLNG/MLLNG ~\n Q335=${o.dia ?? 10} ;NOMINAL DIAMETER ~\n Q239=${o.pitch ?? 1.5} ;PITCH ~\n Q201=${o.depth ?? -16} ;DEPTH OF THREAD ~\n` +
  ` Q356=${o.hole ?? -20} ;TOTAL HOLE DEPTH ~\n Q253=750 ;F PRE-POSITIONING ~\n Q351=${o.climb ?? 1} ;CLIMB OR UP-CUT ~\n Q202=${o.peck ?? 5} ;PLUNGING DEPTH ~\n` +
  ` Q258=${o.stop ?? 0.2} ;ADVANCED STOP DISTANCE ~\n Q257=${o.brk ?? 5} ;DEPTH FOR CHIP BRKNG ~\n Q256=${o.back ?? 0.2} ;DIST FOR CHIP BRKNG ~\n` +
  ` Q358=${o.front ?? 0} ;DEPTH AT FRONT ~\n Q359=${o.offset ?? 0} ;OFFSET AT FRONT ~\n Q200=2 ;SET-UP CLEARANCE ~\n Q203=+30 ;SURFACE COORDINATE ~\n` +
  ` Q204=50 ;2ND SET-UP CLEARANCE ~\n Q206=150 ;FEED RATE FOR PLNGNG ~\n Q207=500 ;FEED RATE FOR MILLING ~\n Q512=50 ;FEED RATE FOR APPROACH`;
const mir = (m: string): string => (m ? `3 CYCL DEF 8.0 MIRROR IMAGE\n3 CYCL DEF 8.1 ${m}\n` : '');
const prog = (cyc: string, o: { tool?: number; mirror?: string; pre?: string } = {}): NcProgram =>
  parseHeidenhain(`0 BEGIN PGM THREAD MM
1 TOOL DEF 1 L+0 R+${o.tool ?? 3}
2 TOOL CALL 1 Z S3000 F500
${mir(o.mirror ?? '')}${o.pre ?? ''}4 L X+10 Y+20 Z+100 R0 FMAX
5 ${cyc}
6 CYCL CALL
7 L Z+100 FMAX
8 END PGM THREAD MM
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
const END = ['rapid', 10, 20, 80, 'FMAX'];
// 나사 부분(262 길 Q355 = 0 — 오른 나사·하향): 골 30 − 16 = 14에서 한 바퀴 위로, 나선 원 반지름 10/2 − 3 = 2, 피치/4 = 0.375
const THREAD_UP = [
  ['feed', 10, 20, 13.625, 750],
  ['arc', 12, 20, 14, 50, 11, 20, PI],
  ['arc', 12, 20, 15.5, 500, 10, 20, TURN],
  ['arc', 10, 20, 15.875, 500, 11, 20, PI],
];
// 드릴: 윗면 30부터 Q202 = 5씩 전체 구멍 깊이 30 − 20 = 10까지(Q206 = 150), 칩 끊기면 사이마다 Q256 = 0.2만큼 급속으로 물러남
const DRILL_BRK = [
  ['drill', 10, 20, 25, 150],
  ['rapid', 10, 20, 25.2, 'FMAX'],
  ['drill', 10, 20, 20, 150],
  ['rapid', 10, 20, 20.2, 'FMAX'],
  ['drill', 10, 20, 15, 150],
  ['rapid', 10, 20, 15.2, 'FMAX'],
  ['drill', 10, 20, 10, 150],
];

describe('Heidenhain 나사 드릴/밀링 264(iTNC 530 사이클 설명서 4.8절)', () => {
  it('설명서 예(127쪽 — 칩 끊기 Q257 = 5): 안전 거리 → Q202씩 쪼아 드릴하며 사이마다 Q256만큼 물러남 → 나사 360° 나선 → 2차 안전 거리', () => {
    const p = prog(C264());
    expect(p.warnings).toEqual([]);
    expect(callMoves(p)).toEqual([SAFE, ...DRILL_BRK, ...THREAD_UP, END]);
  });

  it('칩 끊기 없음(Q257 = 0 — 124쪽 3): 절입마다 급속으로 안전 거리 → 급속으로 지금 깊이 위 Q258 → 다음 절입', () => {
    expect(callMoves(prog(C264({ brk: 0 })))).toEqual([
      SAFE,
      ['drill', 10, 20, 25, 150],
      SAFE,
      ['rapid', 10, 20, 25.2, 'FMAX'],
      ['drill', 10, 20, 20, 150],
      SAFE,
      ['rapid', 10, 20, 20.2, 'FMAX'],
      ['drill', 10, 20, 15, 150],
      SAFE,
      ['rapid', 10, 20, 15.2, 'FMAX'],
      ['drill', 10, 20, 10, 150],
      ...THREAD_UP,
      END,
    ]);
    // Q258 = 0이면 지금 깊이까지 급속으로 바로
    expect(callMoves(prog(C264({ brk: 0, stop: 0 }))).slice(1, 5)).toEqual([['drill', 10, 20, 25, 150], SAFE, ['rapid', 10, 20, 25, 'FMAX'], ['drill', 10, 20, 20, 150]]);
  });

  it('126쪽: Q202가 0이거나 깊이와 같거나 크면 한 번에 전체 구멍 깊이까지', () => {
    for (const peck of [0, 20, 25]) {
      const p = prog(C264({ peck }));
      expect(p.warnings, `${peck}`).toEqual([]);
      expect(callMoves(p), `${peck}`).toEqual([SAFE, ['drill', 10, 20, 10, 150], ...THREAD_UP, END]);
    }
  });

  it('앞면 카운터싱킹(124쪽 6~8): 드릴 바닥에서 Q253으로 앞면 깊이 → 반원으로 Q359만큼 → 원 → 반원으로 가운데(Q207 — 앞 263의 Q254는 읽지 않음) → 나사', () => {
    const want = [
      SAFE,
      ...DRILL_BRK,
      ['feed', 10, 20, 29, 750],
      ['arc', 10.5, 20, 29, 500, 10.25, 20, PI],
      ['arc', 10.5, 20, 29, 500, 10, 20, TURN],
      ['arc', 10, 20, 29, 500, 10.25, 20, PI],
      ...THREAD_UP,
      END,
    ];
    const p = prog(C264({ front: -1, offset: 0.5 }));
    expect(p.warnings).toEqual([]);
    expect(callMoves(p)).toEqual(want);
    const pre = '3 CYCL DEF 263 THREAD MLLNG/CNTSNKG ~\n Q254=150 ;F COUNTERSINKING ~\n Q355=3 ;THREADS PER STEP\n';
    const after = prog(C264({ front: -1, offset: 0.5 }), { pre });
    expect(after.warnings).toEqual([]);
    expect(callMoves(after)).toEqual(want);
  });

  it('125쪽 — 깊이를 0으로 두면 그 단계는 하지 않음, 가공 방향은 Q201 → Q356 → Q358 차례의 부호 · 셋 다 0이면 「깊이가 0」', () => {
    // 구멍 깊이 0: 드릴 없이 나사만
    expect(callMoves(prog(C264({ hole: 0 })))).toEqual([SAFE, ...THREAD_UP, END]);
    // 나사 깊이 0: 드릴만
    expect(callMoves(prog(C264({ depth: 0 })))).toEqual([SAFE, ...DRILL_BRK, END]);
    // 앞면만: 방향은 Q358 부호
    const front = prog(C264({ depth: 0, hole: 0, front: -1, offset: 0.5 }));
    expect(front.warnings).toEqual([]);
    expect(callMoves(front)).toEqual([
      SAFE,
      ['feed', 10, 20, 29, 750],
      ['arc', 10.5, 20, 29, 500, 10.25, 20, PI],
      ['arc', 10.5, 20, 29, 500, 10, 20, TURN],
      ['arc', 10, 20, 29, 500, 10.25, 20, PI],
      END,
    ]);
    const none = prog(C264({ depth: 0, hole: 0, front: 0 }));
    expect(bare(none)).toEqual(['CYCL DEF 264: 깊이가 0']);
    expect(callMoves(none)).toEqual([]);
  });

  it('Q351 = −1(상향): 앞면 원은 시계, 오른 나사는 윗면에서 골로(115쪽 표 — 262와 같음) · 한 축 대칭이면 돌기가 바뀜(116쪽)', () => {
    expect(callMoves(prog(C264({ climb: -1, front: -1, offset: 0.5 }))).slice(8)).toEqual([
      ['feed', 10, 20, 29, 750],
      ['arc', 10.5, 20, 29, 500, 10.25, 20, -PI],
      ['arc', 10.5, 20, 29, 500, 10, 20, -TURN],
      ['arc', 10, 20, 29, 500, 10.25, 20, -PI],
      ['feed', 10, 20, 15.875, 750],
      ['arc', 12, 20, 15.5, 50, 11, 20, -PI],
      ['arc', 12, 20, 14, 500, 10, 20, -TURN],
      ['arc', 10, 20, 13.625, 500, 11, 20, -PI],
      END,
    ]);
    for (const m of ['', 'X', 'Y', 'X Y']) {
      const p = prog(C264({ front: -1, offset: 0.5 }), { mirror: m });
      expect(p.arcs.count, m).toBe(6);
      const flip = m === 'X' || m === 'Y';
      expect([...p.arcs.sweep].every((s) => (flip ? s < 0 : s > 0)), m).toBe(true);
    }
  });

  it('앞 262의 Q355가 남아 있어도 264 나사는 360° 나선 하나 · DIN/ISO G264 · G79도 같은 길', () => {
    const pre = '3 CYCL DEF 262 THREAD MILLING ~\n Q355=3 ;THREADS PER STEP\n';
    const p = prog(C264(), { pre });
    expect(p.warnings).toEqual([]);
    expect(callMoves(p)).toEqual(callMoves(prog(C264())));
    const iso = parseHeidenhain(`%THREAD G71 *
N10 G99 T1 L+0 R+3 *
N20 T1 G17 S3000 *
N30 G00 G40 G90 X+10 Y+20 Z+100 *
N40 G264 Q335=10 Q239=+1.5 Q201=-16 Q356=-20 Q253=750 Q351=+1 Q202=5 Q258=0.2 Q257=5 Q256=0.2 Q358=+0 Q359=+0 Q200=2 Q203=+30 Q204=50 Q206=150 Q207=500 Q512=50 *
N50 G79 *
N60 G00 Z+100 *
N99999999 %THREAD G71 *
`);
    expect(iso.warnings).toEqual([]);
    expect(callMoves(iso)).toEqual(callMoves(prog(C264())));
  });

  it('그리지 않는 것은 있는 경고 틀로(네 언어 번역됨): 지름 없음·피치 0·공구가 나사보다 큼 · 아주 작은 Q202는 쪼기 안전장치', () => {
    const cases: [NcProgram, string][] = [
      [prog(C264({ dia: 0 })), 'CYCL DEF 264: Q335 값이 없어 해석하지 못함'],
      [prog(C264({ pitch: 0 })), 'CYCL DEF 264: Q239 값이 없어 해석하지 못함'],
      [prog(C264(), { tool: 6 }), 'CYCL DEF 264: 공구가 윤곽보다 커서 그리지 않음'],
    ];
    for (const [p, w] of cases) {
      expect(bare(p), w).toEqual([w]);
      expect(p.arcs.count, w).toBe(0);
      for (const code of ['en', 'de', 'ja', 'zh-CN']) expect(translate(w, code), `${code}: ${w}`).not.toMatch(/[가-힣]/);
    }
    // Q202 = 0.001로 깊이 20: 쪼기 10000번에서 멈추고(그 깊이 30 − 10 = 20) 나사는 그대로 그림
    const tiny = prog(C264({ peck: 0.001 }));
    const w = 'CYCL DEF 264: 쪼기가 10000번을 넘어 바닥에 닿기 전에 멈춤';
    expect(bare(tiny)).toEqual([w]);
    for (const code of ['en', 'de', 'ja', 'zh-CN']) expect(translate(w, code), `${code}: ${w}`).not.toMatch(/[가-힣]/);
    const rows = callMoves(tiny);
    const drills = rows.filter((r) => r[0] === 'drill');
    expect(drills.length).toBe(10000);
    expect(drills.at(-1)![3]).toBe(20);
    expect(rows.slice(-5)).toEqual([...THREAD_UP, END]);
  });
});
