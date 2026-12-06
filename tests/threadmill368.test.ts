/**
 * Heidenhain 나사 밀링 사이클 262(THREAD MILLING)(368차) — HEIDENHAIN iTNC 530 사이클 프로그래밍 설명서(SW 60642x-04 SP8, 문서 670388-25)
 * 4.6절 117~119쪽·4.5절 115~116쪽대로:
 * 117쪽 차례 — ① 공구 축으로 급속 윗면 위 안전 거리 ② 위치 잡기 이송(Q253)으로 시작 면 ③ 접선 나선으로 나사 지름에 ④ Q355대로 나선
 * ⑤ 접선으로 나와 작업 평면의 시작점(구멍 가운데) ⑥ 급속으로 2차 안전 거리 / 118쪽 — 가운데에서 반원으로 접근, 깊이 0이면 하지 않음 /
 * 119쪽 매개변수 — Q335 호칭 지름·Q239 피치(+ 오른 나사, − 왼 나사)·Q201 나사 깊이·Q355(0 = 360° 나선 하나로 나사 깊이까지, 1 = 나사 길이 전체를
 * 이어진 나선, >1 = 접근·이탈이 있는 나선 여럿 — 사이에 Q355 × 피치만큼 옮김)·Q253·Q351(+1 하향, −1 상향)·Q207·Q512 접근 이송·예(아래 C262가 그 예의 값) /
 * 115쪽 가공 방향 표(안 나사) — 오른 나사 + 하향 Z+, 오른 나사 + 상향 Z−, 왼 나사 + 하향 Z−, 왼 나사 + 상향 Z+ / 116쪽 — 한 축 대칭이면 나사 가공 방향이 바뀜.
 * 정해 그린 것(설명서에 셈이 없음): 나선 원 반지름 = Q335/2 − 공구 반지름, 접근·이탈은 구멍 가운데와 나선 시작·끝점(시작점은 첫 축 + 쪽)을 지름으로 하는
 * 반원(나선과 같은 돌기)에 공구 축으로 나선 기울기 그대로 피치/4, 시작 면 = 접근 반원 시작 높이, Q355 = 0·>1의 나선 하나는 한 바퀴(0은 골 쪽 피치 하나,
 * >1은 골에서 Q355 × 피치씩 쌓은 자리), 접근 이송 Q512·나선·이탈 Q207·위치 잡기와 나선 사이 Q253.
 * 모두 직접 만든 작은 합성 프로그램
 */
import { describe, expect, it } from 'vitest';
import { translate } from '../site/i18n.mjs';
import { parseHeidenhain } from '../src/heidenhain';
import { MOVE_ARC, MOVE_KIND_NAMES, MOVE_RAPID, moveEnd, type NcProgram } from '../src/model';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
type Opt = { dia?: number; pitch?: number; depth?: number; per?: number; climb?: number };
const C262 = (o: Opt = {}): string =>
  `CYCL DEF 262 THREAD MILLING ~\n Q335=${o.dia ?? 10} ;NOMINAL DIAMETER ~\n Q239=${o.pitch ?? 1.5} ;PITCH ~\n Q201=${o.depth ?? -20} ;DEPTH OF THREAD ~\n` +
  ` Q355=${o.per ?? 0} ;THREADS PER STEP ~\n Q253=750 ;F PRE-POSITIONING ~\n Q351=${o.climb ?? 1} ;CLIMB OR UP-CUT ~\n Q200=2 ;SET-UP CLEARANCE ~\n` +
  ` Q203=+30 ;SURFACE COORDINATE ~\n Q204=50 ;2ND SET-UP CLEARANCE ~\n Q207=500 ;FEED RATE FOR MILLING ~\n Q512=50 ;FEED RATE FOR APPROACH`;
const mir = (m: string): string => (m ? `3 CYCL DEF 8.0 MIRROR IMAGE\n3 CYCL DEF 8.1 ${m}\n` : '');
const prog = (cyc: string, o: { tool?: number; call?: string; mirror?: string } = {}): NcProgram =>
  parseHeidenhain(`0 BEGIN PGM THREAD MM
1 TOOL DEF 1 L+0 R+${o.tool ?? 3}
2 TOOL CALL 1 Z S3000 F500
${mir(o.mirror ?? '')}4 L X+10 Y+20 Z+100 R0 FMAX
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
/** 나선(중심이 구멍 가운데인 원호)만: [끝 높이, 중심각] */
const helices = (p: NcProgram, cx = 10, cy = 20): number[][] =>
  callMoves(p)
    .filter((r) => r[0] === 'arc' && r[5] === cx && r[6] === cy)
    .map((r) => [r[3] as number, r[7] as number]);
const bare = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''));
const PI = r3(Math.PI);
const TURN = r3(2 * Math.PI);

describe('Heidenhain 나사 밀링 262(iTNC 530 사이클 설명서 4.6절)', () => {
  it('설명서 예(119쪽): 오른 나사·하향 → Z+(115쪽 표), Q355 = 0이면 골 쪽 한 바퀴 — 가운데에서 반원 접근(Q512) → 나선(Q207) → 반원 이탈 → 2차 안전 거리', () => {
    const p = prog(C262());
    expect(p.warnings).toEqual([]);
    // 윗면 30 · 안전 거리 2 → 32, 골 30 − 20 = 10, 나선 원 반지름 10/2 − 3 = 2, 피치/4 = 0.375, 2차 안전 거리 30 + 50
    expect(callMoves(p)).toEqual([
      ['rapid', 10, 20, 32, 'FMAX'],
      ['feed', 10, 20, 9.625, 750],
      ['arc', 12, 20, 10, 50, 11, 20, PI],
      ['arc', 12, 20, 11.5, 500, 10, 20, TURN],
      ['arc', 10, 20, 11.875, 500, 11, 20, PI],
      ['rapid', 10, 20, 80, 'FMAX'],
    ]);
  });

  it('Q355 = 1: 나사 길이 전체를 이어진 나선 — 오른 나사·상향이면 Z−(윗면에서 골로)·시계', () => {
    expect(callMoves(prog(C262({ per: 1, climb: -1 })))).toEqual([
      ['rapid', 10, 20, 32, 'FMAX'],
      ['feed', 10, 20, 30.375, 750],
      ['arc', 12, 20, 30, 50, 11, 20, -PI],
      // 20/1.5 바퀴 시계 → 끝 각 −120°
      ['arc', 9, 18.268, 10, 500, 10, 20, r3((-2 * Math.PI * 20) / 1.5)],
      ['arc', 10, 20, 9.625, 500, 9.5, 19.134, -PI],
      ['rapid', 10, 20, 80, 'FMAX'],
    ]);
  });

  it('Q355 > 1: 한 바퀴 나선 여럿을 Q355 × 피치씩 — 왼 나사·하향이면 Z−(위에서부터)·반시계, 나선 사이는 가운데로 나와 Q253으로 옮김', () => {
    const p = prog(C262({ pitch: -1.5, per: 3 }));
    expect(p.warnings).toEqual([]);
    // 3 × 1.5 = 4.5씩, 길이 20 → 다섯 자리(골에서 0·4.5·9·13.5·18), 위에서부터 한 바퀴씩 내려감
    expect(helices(p)).toEqual([
      [28, TURN],
      [23.5, TURN],
      [19, TURN],
      [14.5, TURN],
      [10, TURN],
    ]);
    const rows = callMoves(p);
    expect(rows.filter((r) => r[0] === 'feed').map((r) => [r[3], r[4]])).toEqual([
      [29.875, 750],
      [25.375, 750],
      [20.875, 750],
      [16.375, 750],
      [11.875, 750],
    ]);
    expect(rows).toHaveLength(1 + 5 * 4 + 1);
  });

  it('116쪽: 한 축 대칭(사이클 8)이면 나사 가공 방향(돌기)이 바뀜, 두 축이면 그대로 — 공구 축 방향(Z+)은 그대로', () => {
    for (const m of ['', 'X', 'Y', 'X Y']) {
      const p = prog(C262(), { mirror: m });
      expect(p.arcs.count, m).toBe(3);
      const flip = m === 'X' || m === 'Y';
      expect([...p.arcs.sweep].every((s) => (flip ? s < 0 : s > 0)), m).toBe(true);
      expect(helices(p, m.includes('X') ? -10 : 10, m.includes('Y') ? -20 : 20), m).toEqual([[11.5, flip ? -TURN : TURN]]);
    }
  });

  it('그리지 않는 것은 있는 경고 틀로(네 언어 번역됨): 지름 없음·피치 0·공구가 나사보다 큼·깊이 0(118쪽)', () => {
    const cases: [NcProgram, string][] = [
      [prog(C262({ dia: 0 })), 'CYCL DEF 262: Q335 값이 없어 해석하지 못함'],
      [prog(C262({ pitch: 0 })), 'CYCL DEF 262: Q239 값이 없어 해석하지 못함'],
      [prog(C262(), { tool: 6 }), 'CYCL DEF 262: 공구가 윤곽보다 커서 그리지 않음'],
      [prog(C262({ depth: 0 })), 'CYCL DEF 262: 깊이가 0'],
    ];
    for (const [p, w] of cases) {
      expect(bare(p), w).toEqual([w]);
      expect(p.arcs.count, w).toBe(0);
      for (const code of ['en', 'de', 'ja', 'zh-CN']) expect(translate(w, code), `${code}: ${w}`).not.toMatch(/[가-힣]/);
    }
  });

  it('M99로 두 자리·DIN/ISO G262 · G79도 같은 길', () => {
    const two = prog(C262(), { call: '6 L X+10 Y+20 R0 FMAX M99\n6 L X+40 Y+20 R0 FMAX M99' });
    expect(two.warnings).toEqual([]);
    // 한 바퀴 나선 둘 — 구멍 가운데마다
    const turns = [...Array(two.arcs.count).keys()].filter((k) => r3(two.arcs.sweep[k]!) === TURN).map((k) => [r3(two.arcs.center[k * 3]!), r3(two.arcs.center[k * 3 + 1]!)]);
    expect(turns).toEqual([
      [10, 20],
      [40, 20],
    ]);
    const iso = parseHeidenhain(`%THREAD G71 *
N10 G99 T1 L+0 R+3 *
N20 T1 G17 S3000 *
N30 G00 G40 G90 X+10 Y+20 Z+100 *
N40 G262 Q335=10 Q239=+1.5 Q201=-20 Q355=0 Q253=750 Q351=+1 Q200=2 Q203=+30 Q204=50 Q207=500 Q512=50 *
N50 G79 *
N60 G00 Z+100 *
N99999999 %THREAD G71 *
`);
    expect(iso.warnings).toEqual([]);
    expect(callMoves(iso)).toEqual(callMoves(prog(C262())));
  });
});
