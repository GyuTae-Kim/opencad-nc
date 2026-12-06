/**
 * Heidenhain 나사 밀링/카운터싱킹 사이클 263(THREAD MILLING/COUNTERSINKING)(370차) — HEIDENHAIN iTNC 530 사이클 프로그래밍 설명서
 * (SW 60642x-04 SP8, 문서 670388-25) 4.7절 120~123쪽·4.5절 116쪽대로:
 * 120쪽 차례 — ① 공구 축으로 급속 윗면 위 안전 거리 / 카운터싱킹: ② 위치 잡기 이송(Q253)으로 카운터싱킹 깊이 − 안전 거리, 그 뒤 카운터싱킹
 * 이송(Q254)으로 카운터싱킹 깊이 ③ 옆 안전 거리(Q357)가 있으면 Q253으로 바로 카운터싱킹 깊이 ④ 심 지름에 접선으로 다가가 원을 돎 /
 * 앞면 카운터싱킹: ⑤ Q253으로 앞면 깊이(Q358) ⑥ 가운데에서 반원으로 앞면 거리(Q359)만큼 나가 Q254로 원 ⑦ 반원으로 구멍 가운데 /
 * 나사: ⑧ Q253으로 나사 시작 면 ⑨ 접선 나선으로 나사 지름에 — 360° 나선 ⑩ 접선으로 나와 작업 평면의 시작점 ⑪ 급속으로 2차 안전 거리 /
 * 121쪽 — 가공 방향은 나사 깊이 → 카운터싱킹 깊이 → 앞면 깊이 차례로 부호가 정함, 깊이를 0으로 두면 그 단계는 하지 않음, 앞면만 하려면 Q356 = 0 /
 * 122~123쪽 매개변수 — Q335·Q239·Q201·Q356·Q253·Q351·Q200·Q357·Q358·Q359·Q203·Q204·Q254·Q207·Q512·예(아래 C263이 그 예의 값) /
 * 116쪽 — 한 축 대칭이면 나사 가공 방향이 바뀜.
 * 정해 그린 것(설명서에 셈이 없음): 심 지름 = Q335 − |Q239|(공구 중심 원 반지름 = 심 지름/2 − 공구 반지름, 0 이하이면 원 없음),
 * 카운터싱킹·앞면 원은 가운데와 원 위 첫 축 + 쪽 점을 지름으로 하는 반원으로 들고 나며(높이 그대로) 반원·원 모두 Q254,
 * 나사는 262 길(368차)의 Q355 = 0 꼴(앞 사이클의 Q355는 읽지 않음), 세 단계 돌기 모두 Q351(+1 반시계·−1 시계).
 * 모두 직접 만든 작은 합성 프로그램
 */
import { describe, expect, it } from 'vitest';
import { translate } from '../site/i18n.mjs';
import { parseHeidenhain } from '../src/heidenhain';
import { MOVE_ARC, MOVE_KIND_NAMES, MOVE_RAPID, moveEnd, type NcProgram } from '../src/model';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
type Opt = { dia?: number; pitch?: number; depth?: number; sink?: number; climb?: number; side?: number; front?: number; offset?: number };
const C263 = (o: Opt = {}): string =>
  `CYCL DEF 263 THREAD MLLNG/CNTSNKG ~\n Q335=${o.dia ?? 10} ;NOMINAL DIAMETER ~\n Q239=${o.pitch ?? 1.5} ;PITCH ~\n Q201=${o.depth ?? -16} ;DEPTH OF THREAD ~\n` +
  ` Q356=${o.sink ?? -20} ;COUNTERSINKING DEPTH ~\n Q253=750 ;F PRE-POSITIONING ~\n Q351=${o.climb ?? 1} ;CLIMB OR UP-CUT ~\n Q200=2 ;SET-UP CLEARANCE ~\n` +
  ` Q357=${o.side ?? 0.2} ;CLEARANCE TO SIDE ~\n Q358=${o.front ?? 0} ;DEPTH AT FRONT ~\n Q359=${o.offset ?? 0} ;OFFSET AT FRONT ~\n Q203=+30 ;SURFACE COORDINATE ~\n` +
  ` Q204=50 ;2ND SET-UP CLEARANCE ~\n Q254=150 ;F COUNTERSINKING ~\n Q207=500 ;FEED RATE FOR MILLING ~\n Q512=50 ;FEED RATE FOR APPROACH`;
const mir = (m: string): string => (m ? `3 CYCL DEF 8.0 MIRROR IMAGE\n3 CYCL DEF 8.1 ${m}\n` : '');
const prog = (cyc: string, o: { tool?: number; call?: string; mirror?: string; pre?: string } = {}): NcProgram =>
  parseHeidenhain(`0 BEGIN PGM THREAD MM
1 TOOL DEF 1 L+0 R+${o.tool ?? 3}
2 TOOL CALL 1 Z S3000 F500
${mir(o.mirror ?? '')}${o.pre ?? ''}4 L X+10 Y+20 Z+100 R0 FMAX
5 ${cyc}
${o.call ?? '6 CYCL CALL'}
7 L Z+100 FMAX
8 END PGM THREAD MM
`);
/** 첫 원호를 낸 블록(사이클을 부른 블록)의 이동: [꼴, 끝점 xyz, 이송(급속은 'FMAX')(, 원호면 중심 xy·중심각)] */
const callMoves = (p: NcProgram): (string | number)[][] => {
  const m = p.moves;
  const at = [...Array(m.count).keys()].find((i) => m.kind[i] === MOVE_ARC);
  if (at === undefined) return [];
  const out: (string | number)[][] = [];
  for (let i = 0; i < m.count; i++) {
    if (m.line[i] !== m.line[at]) continue;
    const row: (string | number)[] = [MOVE_KIND_NAMES[m.kind[i]!]!, ...moveEnd(m, i).map(r3), m.kind[i] === MOVE_RAPID ? 'FMAX' : r3(m.feed[i]!)];
    if (m.kind[i] === MOVE_ARC) {
      const k = m.arc[i]!;
      row.push(r3(p.arcs.center[k * 3]!), r3(p.arcs.center[k * 3 + 1]!), r3(p.arcs.sweep[k]!));
    }
    out.push(row);
  }
  return out;
};
/** 나선(중심이 구멍 가운데이고 높이가 바뀌는 원호)만: [끝 높이, 중심각] */
const helices = (p: NcProgram): number[][] => {
  const rows = callMoves(p);
  return rows
    .filter((r, i) => r[0] === 'arc' && r[5] === 10 && r[6] === 20 && i > 0 && r[3] !== rows[i - 1]![3])
    .map((r) => [r[3] as number, r[7] as number]);
};
const bare = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''));
const PI = r3(Math.PI);
const TURN = r3(2 * Math.PI);
// 나사 부분(262 길 Q355 = 0 — 오른 나사·하향): 골 30 − 16 = 14에서 한 바퀴 위로, 나선 원 반지름 10/2 − 3 = 2, 피치/4 = 0.375
const THREAD_UP = [
  ['feed', 10, 20, 13.625, 750],
  ['arc', 12, 20, 14, 50, 11, 20, PI],
  ['arc', 12, 20, 15.5, 500, 10, 20, TURN],
  ['arc', 10, 20, 15.875, 500, 11, 20, PI],
];

describe('Heidenhain 나사 밀링/카운터싱킹 263(iTNC 530 사이클 설명서 4.7절)', () => {
  it('설명서 예(123쪽): Q357 > 0이면 Q253으로 바로 카운터싱킹 깊이 → 심 지름 원(Q254) → 나사 360° 나선 → 2차 안전 거리', () => {
    const p = prog(C263());
    expect(p.warnings).toEqual([]);
    // 윗면 30 · 안전 거리 2 → 32, 카운터싱킹 깊이 30 − 20 = 10, 심 지름 10 − 1.5 = 8.5 → 공구 중심 원 반지름 4.25 − 3 = 1.25
    expect(callMoves(p)).toEqual([
      ['rapid', 10, 20, 32, 'FMAX'],
      ['feed', 10, 20, 10, 750],
      ['arc', 11.25, 20, 10, 150, 10.625, 20, PI],
      ['arc', 11.25, 20, 10, 150, 10, 20, TURN],
      ['arc', 10, 20, 10, 150, 10.625, 20, PI],
      ...THREAD_UP,
      ['rapid', 10, 20, 80, 'FMAX'],
    ]);
  });

  it('Q357 = 0(120쪽 2): Q253으로 카운터싱킹 깊이 − 안전 거리, 그 뒤 Q254로 카운터싱킹 깊이', () => {
    expect(callMoves(prog(C263({ side: 0 }))).slice(0, 4)).toEqual([
      ['rapid', 10, 20, 32, 'FMAX'],
      ['feed', 10, 20, 12, 750],
      ['feed', 10, 20, 10, 150],
      ['arc', 11.25, 20, 10, 150, 10.625, 20, PI],
    ]);
  });

  it('앞면만(121쪽 — Q356 = 0): Q253으로 앞면 깊이 Q358 → 반원으로 Q359만큼 → 원 → 반원으로 가운데(Q254) → 나사', () => {
    const p = prog(C263({ sink: 0, front: -1, offset: 0.5 }));
    expect(p.warnings).toEqual([]);
    expect(callMoves(p)).toEqual([
      ['rapid', 10, 20, 32, 'FMAX'],
      ['feed', 10, 20, 29, 750],
      ['arc', 10.5, 20, 29, 150, 10.25, 20, PI],
      ['arc', 10.5, 20, 29, 150, 10, 20, TURN],
      ['arc', 10, 20, 29, 150, 10.25, 20, PI],
      ...THREAD_UP,
      ['rapid', 10, 20, 80, 'FMAX'],
    ]);
  });

  it('나사 깊이 0(121쪽 — 그 단계는 하지 않음): 카운터싱킹만, 가공 방향은 카운터싱킹 깊이 부호 — 셋 다 0이면 「깊이가 0」', () => {
    const p = prog(C263({ depth: 0 }));
    expect(p.warnings).toEqual([]);
    expect(callMoves(p)).toEqual([
      ['rapid', 10, 20, 32, 'FMAX'],
      ['feed', 10, 20, 10, 750],
      ['arc', 11.25, 20, 10, 150, 10.625, 20, PI],
      ['arc', 11.25, 20, 10, 150, 10, 20, TURN],
      ['arc', 10, 20, 10, 150, 10.625, 20, PI],
      ['rapid', 10, 20, 80, 'FMAX'],
    ]);
    const none = prog(C263({ depth: 0, sink: 0, front: 0 }));
    expect(bare(none)).toEqual(['CYCL DEF 263: 깊이가 0']);
    expect(none.arcs.count).toBe(0);
  });

  it('Q351 = −1(상향): 원 둘 다 시계, 오른 나사는 윗면에서 골로(115쪽 표 — 262와 같음)', () => {
    expect(callMoves(prog(C263({ climb: -1 })))).toEqual([
      ['rapid', 10, 20, 32, 'FMAX'],
      ['feed', 10, 20, 10, 750],
      ['arc', 11.25, 20, 10, 150, 10.625, 20, -PI],
      ['arc', 11.25, 20, 10, 150, 10, 20, -TURN],
      ['arc', 10, 20, 10, 150, 10.625, 20, -PI],
      ['feed', 10, 20, 15.875, 750],
      ['arc', 12, 20, 15.5, 50, 11, 20, -PI],
      ['arc', 12, 20, 14, 500, 10, 20, -TURN],
      ['arc', 10, 20, 13.625, 500, 11, 20, -PI],
      ['rapid', 10, 20, 80, 'FMAX'],
    ]);
  });

  it('앞 262의 Q355가 남아 있어도 263 나사는 360° 나선 하나(120쪽 9) · 공구가 심 지름보다 크면 카운터싱킹 원 없이 내려갔다 옴', () => {
    const pre = '3 CYCL DEF 262 THREAD MILLING ~\n Q355=3 ;THREADS PER STEP\n';
    const p = prog(C263(), { pre });
    expect(p.warnings).toEqual([]);
    expect(helices(p)).toEqual([[15.5, TURN]]);
    expect(callMoves(p)).toEqual(callMoves(prog(C263())));
    // 공구 반지름 4.5: 심 원 4.25 − 4.5 < 0 → 원 없음, 나사 원 5 − 4.5 = 0.5 → 나선은 그림
    const big = prog(C263(), { tool: 4.5 });
    expect(big.warnings).toEqual([]);
    expect(big.arcs.count).toBe(3);
    expect(helices(big)).toEqual([[15.5, TURN]]);
    expect(callMoves(big).slice(0, 3)).toEqual([
      ['rapid', 10, 20, 32, 'FMAX'],
      ['feed', 10, 20, 10, 750],
      ['feed', 10, 20, 13.625, 750],
    ]);
  });

  it('116쪽: 한 축 대칭(사이클 8)이면 돌기가 바뀜, 두 축이면 그대로 · DIN/ISO G263 · G79도 같은 길', () => {
    for (const m of ['', 'X', 'Y', 'X Y']) {
      const p = prog(C263(), { mirror: m });
      expect(p.arcs.count, m).toBe(6);
      const flip = m === 'X' || m === 'Y';
      expect([...p.arcs.sweep].every((s) => (flip ? s < 0 : s > 0)), m).toBe(true);
    }
    const iso = parseHeidenhain(`%THREAD G71 *
N10 G99 T1 L+0 R+3 *
N20 T1 G17 S3000 *
N30 G00 G40 G90 X+10 Y+20 Z+100 *
N40 G263 Q335=10 Q239=+1.5 Q201=-16 Q356=-20 Q253=750 Q351=+1 Q200=2 Q357=0.2 Q358=+0 Q359=+0 Q203=+30 Q204=50 Q254=150 Q207=500 Q512=50 *
N50 G79 *
N60 G00 Z+100 *
N99999999 %THREAD G71 *
`);
    expect(iso.warnings).toEqual([]);
    expect(callMoves(iso)).toEqual(callMoves(prog(C263())));
  });

  it('그리지 않는 것은 있는 경고 틀로(네 언어 번역됨): 지름 없음·피치 0·공구가 나사보다 큼', () => {
    const cases: [NcProgram, string][] = [
      [prog(C263({ dia: 0 })), 'CYCL DEF 263: Q335 값이 없어 해석하지 못함'],
      [prog(C263({ pitch: 0 })), 'CYCL DEF 263: Q239 값이 없어 해석하지 못함'],
      [prog(C263(), { tool: 6 }), 'CYCL DEF 263: 공구가 윤곽보다 커서 그리지 않음'],
    ];
    for (const [p, w] of cases) {
      expect(bare(p), w).toEqual([w]);
      expect(p.arcs.count, w).toBe(0);
      for (const code of ['en', 'de', 'ja', 'zh-CN']) expect(translate(w, code), `${code}: ${w}`).not.toMatch(/[가-힣]/);
    }
  });
});
