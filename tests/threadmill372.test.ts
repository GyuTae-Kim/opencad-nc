/**
 * Heidenhain 나선 나사 드릴/밀링 사이클 265(HELICAL THREAD DRILLING/MILLING)(372차) — HEIDENHAIN iTNC 530 사이클 프로그래밍 설명서
 * (SW 60642x-04 SP8, 문서 670388-25) 4.9절 128~131쪽대로:
 * 128쪽 차례 — ① 공구 축으로 급속 윗면 위 안전 거리 / 앞면 카운터싱킹: ② 나사 앞이면 카운터싱킹 이송(Q254)으로, 나사 뒤면 위치 잡기 이송(Q253)으로
 * 앞면 깊이(Q358) ③ 가운데에서 반원으로 앞면 거리(Q359)만큼 나가 Q254로 원 ④ 반원으로 구멍 가운데 / 나사: ⑤ Q253으로 나사 시작 면
 * ⑥ 접선 나선으로 나사 지름에 ⑦ 나사 깊이까지 이어진 아래 방향 나선 ⑧ 접선으로 나와 작업 평면의 시작점 / ⑨ 급속으로 2차 안전 거리 /
 * 129쪽 — 가공 방향은 나사 깊이 → 앞면 깊이 차례로 부호가 정함, 깊이를 0으로 두면 그 단계는 하지 않음, 밀링 꼴은 나사 방향과 공구 회전 방향으로 정함 /
 * 130쪽 — Q360: 0 = 나사 앞에 카운터싱킹, 1 = 나사 뒤에 / 130~131쪽 매개변수와 예(아래 C265가 그 예의 값).
 * 정해 그린 것(설명서에 셈이 없음): 나선은 윗면에서 나사 깊이까지 이어진 한 줄(262 길(368차)의 Q355 = 1 꼴 — 접근·이탈 반원, 피치/4),
 * 265에는 Q351이 없어 돌기는 나사 방향으로만(오른 나사 시계·왼 나사 반시계 — 아래로 가므로), 앞면 원도 같은 돌기;
 * 265에는 Q512·Q355·Q356·Q202가 없어 앞 사이클에서 남은 값은 읽지 않음(접근은 Q207, 드릴·층 안전장치 없음).
 * 모두 직접 만든 작은 합성 프로그램
 */
import { describe, expect, it } from 'vitest';
import { translate } from '../site/i18n.mjs';
import { parseHeidenhain } from '../src/heidenhain';
import { FLAG_CYCLE, MOVE_ARC, MOVE_KIND_NAMES, MOVE_RAPID, moveEnd, type NcProgram } from '../src/model';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
type Opt = { dia?: number; pitch?: number; depth?: number; front?: number; offset?: number; after?: number };
const C265 = (o: Opt = {}): string =>
  `CYCL DEF 265 HEL. THREAD DRLG/MLG ~\n Q335=${o.dia ?? 10} ;NOMINAL DIAMETER ~\n Q239=${o.pitch ?? 1.5} ;PITCH ~\n Q201=${o.depth ?? -16} ;DEPTH OF THREAD ~\n` +
  ` Q253=750 ;F PRE-POSITIONING ~\n Q358=${o.front ?? 0} ;DEPTH AT FRONT ~\n Q359=${o.offset ?? 0} ;OFFSET AT FRONT ~\n Q360=${o.after ?? 0} ;COUNTERSINK ~\n` +
  ` Q200=2 ;SET-UP CLEARANCE ~\n Q203=+30 ;SURFACE COORDINATE ~\n Q204=50 ;2ND SET-UP CLEARANCE ~\n Q254=150 ;F COUNTERSINKING ~\n Q207=500 ;FEED RATE FOR MILLING`;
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
// 나선 한 줄: 윗면 30에서 골 30 − 16 = 14까지 16 / 1.5 = 10⅔바퀴
const HELIX = r3((2 * Math.PI * 16) / 1.5);
const SAFE = ['rapid', 10, 20, 32, 'FMAX'];
const END = ['rapid', 10, 20, 80, 'FMAX'];
// 오른 나사(Q239 > 0): Q253으로 윗면 위 피치/4 = 30.375 → 접근 반원(시계)으로 윗면 높이에서 나사 지름(나선 원 반지름 10/2 − 3 = 2) →
// 시계 나선으로 골 14까지(끝 각 −240° = (9, 21.732)) → 이탈 반원으로 가운데(피치/4 아래 13.625) — 이송은 모두 Q207
const THREAD_RH = [
  ['feed', 10, 20, 30.375, 750],
  ['arc', 12, 20, 30, 500, 11, 20, -PI],
  ['arc', 9, 21.732, 14, 500, 10, 20, -HELIX],
  ['arc', 10, 20, 13.625, 500, 9.5, 20.866, -PI],
];
// 왼 나사(Q239 < 0): 같은 길을 반시계로(끝 각 +240° = (9, 18.268))
const THREAD_LH = [
  ['feed', 10, 20, 30.375, 750],
  ['arc', 12, 20, 30, 500, 11, 20, PI],
  ['arc', 9, 18.268, 14, 500, 10, 20, HELIX],
  ['arc', 10, 20, 13.625, 500, 9.5, 19.134, PI],
];
// 앞면 원(Q358 = −1 → 높이 29, Q359 = 0.5): 가운데에서 반원 → 한 바퀴 → 반원으로 가운데, Q254 = 150
const ring = (s: number): (string | number)[][] => [
  ['arc', 10.5, 20, 29, 150, 10.25, 20, s * PI],
  ['arc', 10.5, 20, 29, 150, 10, 20, s * TURN],
  ['arc', 10, 20, 29, 150, 10.25, 20, s * PI],
];

describe('Heidenhain 나선 나사 드릴/밀링 265(iTNC 530 사이클 설명서 4.9절)', () => {
  it('설명서 예(131쪽 — 앞면 깊이 0): 안전 거리 → Q253으로 시작 면 → 접선 나선 → 골까지 이어진 아래 방향 나선 → 접선으로 가운데 → 2차 안전 거리', () => {
    const p = prog(C265());
    expect(p.warnings).toEqual([]);
    expect(callMoves(p)).toEqual([SAFE, ...THREAD_RH, END]);
  });

  it('Q360 = 0(나사 앞 — 128쪽 2~4): Q254로 앞면 깊이 → 반원으로 Q359만큼 → 원 → 반원으로 가운데 → Q253으로 나사 시작 면', () => {
    const p = prog(C265({ front: -1, offset: 0.5 }));
    expect(p.warnings).toEqual([]);
    expect(callMoves(p)).toEqual([SAFE, ['feed', 10, 20, 29, 150], ...ring(-1), ...THREAD_RH, END]);
  });

  it('Q360 = 1(나사 뒤 — 128쪽 2): 나사를 먼저 깎고 Q253으로 앞면 깊이 → 원(Q254) → 2차 안전 거리', () => {
    const p = prog(C265({ front: -1, offset: 0.5, after: 1 }));
    expect(p.warnings).toEqual([]);
    expect(callMoves(p)).toEqual([SAFE, ...THREAD_RH, ['feed', 10, 20, 29, 750], ...ring(-1), END]);
  });

  it('129쪽 — 깊이를 0으로 두면 그 단계는 하지 않음, 가공 방향은 Q201 → Q358 차례의 부호 · 둘 다 0이면 「깊이가 0」', () => {
    const before = prog(C265({ depth: 0, front: -1, offset: 0.5 }));
    expect(before.warnings).toEqual([]);
    expect(callMoves(before)).toEqual([SAFE, ['feed', 10, 20, 29, 150], ...ring(-1), END]);
    const after = prog(C265({ depth: 0, front: -1, offset: 0.5, after: 1 }));
    expect(after.warnings).toEqual([]);
    expect(callMoves(after)).toEqual([SAFE, ['feed', 10, 20, 29, 750], ...ring(-1), END]);
    const none = prog(C265({ depth: 0, front: 0 }));
    expect(bare(none)).toEqual(['CYCL DEF 265: 깊이가 0']);
    expect(callMoves(none)).toEqual([]);
  });

  it('왼 나사(Q239 < 0)는 반시계로 같은 아래 방향 나선·앞면 원 · 한 축 대칭이면 돌기가 바뀜(116쪽)', () => {
    const p = prog(C265({ pitch: -1.5, front: -1, offset: 0.5 }));
    expect(p.warnings).toEqual([]);
    expect(callMoves(p)).toEqual([SAFE, ['feed', 10, 20, 29, 150], ...ring(1), ...THREAD_LH, END]);
    for (const m of ['', 'X', 'Y', 'X Y']) {
      const q = prog(C265({ front: -1, offset: 0.5 }), { mirror: m });
      expect(q.arcs.count, m).toBe(6);
      const flip = m === 'X' || m === 'Y';
      expect([...q.arcs.sweep].every((s) => (flip ? s > 0 : s < 0)), m).toBe(true);
    }
  });

  it('앞 사이클에서 남은 Q351·Q355·Q512·Q356·Q202(265 매개변수 아님)는 읽지 않음 · DIN/ISO G265 · G79도 같은 길', () => {
    const pre = '3 CYCL DEF 262 THREAD MILLING ~\n Q351=+1 ;CLIMB OR UP-CUT ~\n Q355=3 ;THREADS PER STEP ~\n Q512=50 ;FEED RATE FOR APPROACH ~\n Q356=-20 ;TOTAL HOLE DEPTH ~\n Q202=0.001 ;PLUNGING DEPTH\n';
    const p = prog(C265({ front: -1, offset: 0.5 }), { pre });
    expect(p.warnings).toEqual([]);
    expect(callMoves(p)).toEqual(callMoves(prog(C265({ front: -1, offset: 0.5 }))));
    const iso = parseHeidenhain(`%THREAD G71 *
N10 G99 T1 L+0 R+3 *
N20 T1 G17 S3000 *
N30 G00 G40 G90 X+10 Y+20 Z+100 *
N40 G265 Q335=10 Q239=+1.5 Q201=-16 Q253=750 Q358=+0 Q359=+0 Q360=0 Q200=2 Q203=+30 Q204=50 Q254=150 Q207=500 *
N50 G79 *
N60 G00 Z+100 *
N99999999 %THREAD G71 *
`);
    expect(iso.warnings).toEqual([]);
    expect(callMoves(iso)).toEqual(callMoves(prog(C265())));
  });

  it('그리지 않는 것은 있는 경고 틀로(네 언어 번역됨): 지름 없음·피치 0·공구가 나사보다 큼', () => {
    const cases: [NcProgram, string][] = [
      [prog(C265({ dia: 0 })), 'CYCL DEF 265: Q335 값이 없어 해석하지 못함'],
      [prog(C265({ pitch: 0 })), 'CYCL DEF 265: Q239 값이 없어 해석하지 못함'],
      [prog(C265(), { tool: 6 }), 'CYCL DEF 265: 공구가 윤곽보다 커서 그리지 않음'],
    ];
    for (const [p, w] of cases) {
      expect(bare(p), w).toEqual([w]);
      expect(p.arcs.count, w).toBe(0);
      for (const code of ['en', 'de', 'ja', 'zh-CN']) expect(translate(w, code), `${code}: ${w}`).not.toMatch(/[가-힣]/);
    }
  });
});
