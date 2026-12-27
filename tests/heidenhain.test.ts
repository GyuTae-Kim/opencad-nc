import { describe, expect, it } from 'vitest';
import { parseHeidenhain } from '../src/heidenhain';
import { MOVE_ARC, MOVE_DRILL, MOVE_FEED, MOVE_RAPID, moveEnd, type NcProgram } from '../src/model';

const ends = (p: NcProgram): number[][] => {
  const out: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) out.push(moveEnd(p.moves, i).map((v) => Math.round(v * 1000) / 1000));
  return out;
};
const deg = (r: number): number => Math.round(((r * 180) / Math.PI) * 1000) / 1000;

const PGM = `0 BEGIN PGM TEIL MM
1 BLK FORM 0.1 Z X+0 Y+0 Z-20
2 BLK FORM 0.2 X+100 Y+80 Z+0
3 TOOL DEF 5 L+0 R+4
4 TOOL CALL 5 Z S3000 F500
5 L Z+50 R0 FMAX M3
6 L X-10 Y-10 R0 FMAX
7 L Z-5 R0 F200
8 L X+0 Y+0 RL
9 L Y+50
10 CC X+20 Y+50
11 C X+40 Y+50 DR-
12 CR X+60 Y+50 R+10 DR+
13 CT X+80 Y+30
14 L IX+10 F AUTO
15 L Z+50 R0 FMAX
16 CYCL DEF 200 DRILLING ~
   Q200=+2 ;SET-UP CLEARANCE ~
   Q201=-15 ;DEPTH ~
   Q206=+150 ;FEED RATE FOR PLNGNG ~
   Q202=+5 ;PLUNGING DEPTH ~
   Q210=+0 ;DWELL TIME AT TOP ~
   Q203=+0 ;SURFACE COORDINATE ~
   Q204=+50 ;2ND SET-UP CLEARANCE ~
   Q211=+0 ;DWELL TIME AT DEPTH
17 L X+10 Y+10 R0 FMAX M99
18 L X+20 FMAX M99
19 CALL LBL 1
20 L Z+100 FMAX M30
21 LBL 1
22 CC X+50 Y+40
23 L X+60 Y+40 FMAX
24 L Z-2 F100
25 CP IPA+720 IZ-4 DR+
26 LP PR+5 PA+90 F100
27 L Z+50 FMAX
28 LBL 0
29 END PGM TEIL MM
`;

describe('Heidenhain 평문', () => {
  const p = parseHeidenhain(PGM);
  it('머리·공작물·공구', () => {
    expect(p.name).toBe('TEIL');
    expect(p.units).toBe('mm');
    expect(p.format).toBe('heidenhain');
    expect(p.dialect).toBe('heidenhain');
    expect(p.stock).toEqual({ min: [0, 0, -20], max: [100, 80, 0] });
    expect(p.tools.map((t) => [t.number, t.diameter])).toEqual([[5, 8]]);
    expect(p.warnings).toEqual([]);
  });
  it('L·FMAX(블록마다)·C·CR·CT·증분', () => {
    // 처음 두 급속은 시작 위치를 몰라 긋지 않는다
    const e = ends(p);
    expect(e.slice(0, 8)).toEqual([
      [-10, -10, -5],
      [0, 0, -5],
      [0, 50, -5],
      [40, 50, -5],
      [60, 50, -5],
      [80, 30, -5],
      [90, 30, -5],
      [90, 30, 50],
    ]);
    expect(Array.from(p.moves.kind.slice(0, 8))).toEqual([MOVE_FEED, MOVE_FEED, MOVE_FEED, MOVE_ARC, MOVE_ARC, MOVE_ARC, MOVE_FEED, MOVE_RAPID]);
    // C DR-: (0,50) → (40,50) 중심 (20,50) 시계 반원
    expect(deg(p.arcs.sweep[0]!)).toBe(-180);
    // CR R+10 DR+: 반원 반시계
    expect(deg(p.arcs.sweep[1]!)).toBe(180);
    // CT: 앞 호의 끝 접선(+Y)에 이어지는 호 — 중심 (80,50), 시계 270도
    expect(Array.from(p.arcs.center.slice(6, 8))).toEqual([80, 50]);
    expect(deg(p.arcs.sweep[2]!)).toBe(-270);
    // F AUTO = TOOL CALL F500
    expect(p.moves.feed[6]).toBe(500);
    expect(p.moves.feed[0]).toBe(200);
    // RL·R0 반경 보정 상태
    expect(p.moves.flags[1]! & 3).toBe(1);
    expect(p.moves.flags[0]! & 3).toBe(0);
  });
  it('CYCL DEF 200 + M99: 윗면부터 펙, 두 번째 안전 높이로', () => {
    expect(p.holes.count).toBe(2);
    expect(Array.from(p.holes.top)).toEqual([10, 10, 2, 20, 10, 2]);
    expect(Array.from(p.holes.bottom)).toEqual([10, 10, -15, 20, 10, -15]);
    const i0 = p.holes.move[0]!;
    const z = ends(p)
      .slice(i0 - 1, i0 + 8)
      .map((v) => v[2]);
    // R(2) → -5 → R → 앞 깊이 위 Q200(-3) → -10 → R → -8 → -15 → 50 (565차: 전에는 0.5 위 — TNC 410 설명서 126쪽 차례 3)
    expect(z).toEqual([2, -5, 2, -3, -10, 2, -8, -15, 50]);
    expect(p.moves.kind[i0]).toBe(MOVE_DRILL);
    expect(p.moves.feed[i0]).toBe(150);
  });
  it('CALL LBL 부프로그램·CP 나선·LP 극좌표', () => {
    const n = p.moves.count;
    const e = ends(p);
    // 마지막 이동은 LBL 0에서 돌아온 뒤 20번 블록(Z+100)
    expect(e[n - 1]).toEqual([50, 45, 100]);
    expect(p.moves.line[n - 1]).toBe(28);
    // CP IPA+720 IZ-4: 두 바퀴 나선
    const cpArc = p.arcs.count - 1;
    expect(deg(p.arcs.sweep[cpArc]!)).toBe(720);
    // LP PR+5 PA+90 → 극 (50,40)에서 (50,45)
    expect(e[n - 3]).toEqual([50, 45, -6]);
  });
  it('637차: CP의 IPA와 DR의 부호가 다르면 말한다. DR을 적지 않았거나 같으면 말하지 않는다', () => {
    const cp = (words: string): [string[], number] => {
      const q = parseHeidenhain(`0 BEGIN PGM R MM\n1 TOOL CALL 1 Z S1000\n2 L X+10 Y+0 Z+0 R0 FMAX\n3 CC X+0 Y+0\n4 C X+0 Y+10 DR- F100\n5 CP ${words}\n6 END PGM R MM\n`);
      return [(q.warningItems ?? []).map((w) => `${w.line + 1} ${w.text}`), deg(q.arcs.sweep[q.arcs.count - 1]!)];
    };
    const SAYS = 'CP의 IPA와 DR의 부호가 다름 — IPA 쪽으로 그림';
    expect(cp('IPA+405 IZ-2 DR-')).toEqual([[`6 ${SAYS}`], 405]);
    expect(cp('IPA-90 DR+')).toEqual([[`6 ${SAYS}`], -90]);
    for (const words of ['IPA+405 IZ-2 DR+', 'IPA-90 DR-', 'IPA+90', 'PA+0 DR-']) expect(cp(words)[0]).toEqual([]);
  });
  it('구간 반복(CALL LBL REP)과 Q 변수·FN', () => {
    const q = parseHeidenhain(`0 BEGIN PGM R MM
1 TOOL CALL 1 Z S1000
2 Q1 = 0
3 L X+0 Y+0 Z+0 R0 FMAX
4 LBL 1
5 FN 1: Q1 = +Q1 + +10
6 L X+Q1 F100
7 CALL LBL 1 REP 2
8 FN 0: Q2 = +3
9 Q3 = Q2 * 2 + SQRT(16)
10 L Y+Q3
11 L Y-Q2
12 END PGM R MM`);
    expect(ends(q).map((v) => [v[0], v[1]])).toEqual([
      [10, 0],
      [20, 0],
      [30, 0],
      [30, 10],
      [30, -3],
    ]);
  });
  it('INCH 단위·모르는 블록 경고·RND(직선 사이 모서리는 둥근 호로)', () => {
    const q = parseHeidenhain(`0 BEGIN PGM X INCH
1 L X+1 Y+0 R0 FMAX
2 L X+2 F10
3 RND R0.1
4 L Y+1
5 PLANE SPATIAL SPA+0 SPB+45 SPC+0
6 END PGM X INCH`);
    expect(q.units).toBe('inch');
    // 예전에는 모서리 그대로(이동 2개 + RND 경고). 이제 L X+2 끝을 0.1 줄이고 반지름 0.1 호를 넣는다
    expect(ends(q)).toEqual([
      [1.9, 0, 0],
      [2, 0.1, 0],
      [2, 1, 0],
    ]);
    expect(q.moves.kind[1]).toBe(MOVE_ARC);
    expect(q.warnings.some((w) => w.includes('RND'))).toBe(false);
    expect(q.warnings.some((w) => w.includes('PLANE'))).toBe(true);
  });

  it('점 패턴 사이클 220(원)·221(격자), 이어 쓰기 줄 끝 주석, 번호만 있는 줄·좌표로 시작하는 블록', () => {
    const q = parseHeidenhain(`0 BEGIN PGM P MM
1
2 TOOL CALL 1 Z S2000 F100
3 CYCL DEF 200 BOHREN ~
    Q200=+2 ;SICHERHEITS-ABST. ~
    Q201=-5 ;TIEFE ~
    Q206=+100 ;VORSCHUB ~
    Q202=+5 ;ZUSTELL-TIEFE ~
    QS500="TEXT" ;GRAVIERTEXT ~
    Q203=+0 ;KOOR. OBERFLAECHE ~
    Q204=+20 ;2. SICHERHEITS-ABST.
4 CYCL DEF 221 MUSTER LINIEN ~
    Q225=+10 ;STARTPUNKT 1. ACHSE ~
    Q226=+5 ;STARTPUNKT 2. ACHSE ~
    Q237=+30 ;ABSTAND 1. ACHSE ~
    Q238=+20 ;ABSTAND 2. ACHSE ~
    Q242=+2 ;ANZAHL SPALTEN ~
    Q243=+2 ;ANZAHL ZEILEN ~
    Q224=+0 ;DREHLAGE
5 CYCL DEF 220 MUSTER KREIS ~
    Q216=+50 ;MITTE 1. ACHSE ~
    Q217=+50 ;MITTE 2. ACHSE ~
    Q244=+40 ;TEILKREIS-DURCHM. ~
    Q245=+0 ;STARTWINKEL ~
    Q246=+360 ;ENDWINKEL ~
    Q247=+0 ;WINKELSCHRITT ~
    Q241=+4 ;ANZAHL BEARBEITUNGEN
6 X+0 Y+0 FMAX
7 END PGM P MM`);
    expect(q.warnings).toEqual([]);
    const tops = [];
    for (let i = 0; i < q.holes.count; i++) tops.push([q.holes.top[i * 3]!, q.holes.top[i * 3 + 1]!].map((v) => Math.round(v * 1000) / 1000));
    expect(tops).toEqual([
      [10, 5],
      [40, 5],
      [10, 25],
      [40, 25],
      [70, 50],
      [50, 70],
      [30, 50],
      [50, 30],
    ]);
    expect(Array.from(q.holes.bottom.filter((_, i) => i % 3 === 2))).toEqual(Array(8).fill(-5));
    // 좌표로 시작하는 블록도 직선(마지막 이동)
    expect(moveEnd(q.moves, q.moves.count - 1).map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 0, 20]);
  });
});

describe('드릴 사이클의 쪼기 차례(565차 — iTNC 530 설명서 281·286~287·291~293·300~301쪽, TNC 410 설명서 126·129~130쪽)', () => {
  const cyc = (def: string, tool = 'S1000 F500'): NcProgram =>
    parseHeidenhain(`0 BEGIN PGM A MM\n1 TOOL CALL 1 Z ${tool}\n2 L X+0 Y+0 Z+100 R0 FMAX M3\n${def}\nL X+10 Y+0 Z+2 FMAX M99\nEND PGM A MM`);
  /** 구멍 이동 차례와 이송: 급2 드-8@150 … */
  const seq = (p: NcProgram): string =>
    ends(p)
      .map((e, i) => `${'급절호드'[p.moves.kind[i]!]}${e[2]}${p.moves.kind[i] === MOVE_RAPID ? '' : `@${Math.round(p.moves.feed[i]! * 1000) / 1000}`}`)
      .slice(1)
      .join(' ');
  const q = (n: number, name: string, v: Record<string, number>): string => `CYCL DEF ${n} ${name} ${Object.entries(v).map(([k, x]) => `${k}=${x}`).join(' ')}`;
  const base = { Q200: 2, Q201: -20, Q206: 150, Q202: 8, Q203: 0, Q204: 50 };

  it('200: 위 휴지 Q210은 물러난 자리마다 — 전에는 시간에서 빠졌다', () => {
    const p = cyc(q(200, 'DRILLING', { ...base, Q210: 1, Q211: 0.5 }));
    expect(seq(p)).toBe('드-8@150 급2 급-6 드-16@150 급2 급-14 드-20@150 급50');
    expect(p.stats.dwellTime).toBeCloseTo(2.5, 9);
  });

  it('203: Q213번 칩을 끊고(Q256) 밖으로, 절입은 Q212씩 줄되 Q205 이상, 물러남은 Q208 — 전에는 넷 다 읽지 않음', () => {
    const v = { ...base, Q202: 5, Q210: 1, Q211: 0.25, Q208: 500, Q256: 0.2 };
    expect(seq(cyc(q(203, 'UNIVERSAL DRILLING', { ...v, Q212: 0, Q213: 3, Q205: 0 })))).toBe('드-5@150 급-4.8 드-10@150 급-9.8 드-15@150 급-14.8 드-20@150 절2@500 급50');
    const p = cyc(q(203, 'UNIVERSAL DRILLING', { ...v, Q202: 8, Q212: 2, Q213: 0, Q205: 5 }));
    expect(seq(p)).toBe('드-8@150 절2@500 급-6 드-14@150 절2@500 급-12 드-19@150 절2@500 급-17 드-20@150 절2@500 급50');
    expect(p.stats.dwellTime).toBeCloseTo(3.25, 9);
    // Q208 = 0이면 들어가는 이송
    expect(seq(cyc(q(203, 'UNIVERSAL DRILLING', { ...base, Q202: 20, Q208: 0 })))).toBe('드-20@150 절2@150 급50');
  });

  it('205: 절입 감소 Q212·Q205, 다시 들어가는 틈 Q258 → Q259, 칩 끊기 Q257·Q256', () => {
    const p = cyc(q(205, 'UNIVERSAL PECKING', { ...base, Q212: 0.5, Q205: 3, Q258: 0.5, Q259: 1, Q257: 0, Q256: 0.2, Q211: 0.25 }));
    expect(seq(p)).toBe('드-8@150 급2 급-7.5 드-15.5@150 급2 급-14.5 드-20@150 급50');
    expect(seq(cyc(q(205, 'UNIVERSAL PECKING', { ...base, Q202: 10, Q212: 0, Q205: 0, Q258: 0.5, Q259: 0.5, Q257: 5, Q256: 0.2 })))).toBe('드-5@150 급-4.8 드-10@150 급2 급-9.5 드-15@150 급-14.8 드-20@150 급50');
  });

  it('205의 깊어진 시작점 Q379: Q253으로 그 위 안전 거리까지 가서 거기서부터 절입을 잰다 — 전에는 윗면부터', () => {
    const v = { ...base, Q212: 0, Q205: 0, Q258: 0.5, Q259: 0.5, Q257: 0, Q256: 0.2, Q253: 750 };
    expect(seq(cyc(q(205, 'UNIVERSAL PECKING', { ...v, Q379: 6 })))).toBe('절-4@750 드-14@150 급2 급-13.5 드-20@150 급50');
    // 바닥보다 깊은 값은 쓰지 않는다
    expect(seq(cyc(q(205, 'UNIVERSAL PECKING', { ...v, Q379: 25 })))).toBe('드-8@150 급2 급-7.5 드-16@150 급2 급-15.5 드-20@150 급50');
  });

  it('209: Q257마다 피치 × Q256만큼 물러나며 탭 — 전에는 한 번에 내려갔다', () => {
    const p = cyc(q(209, 'TAPPING W/ CHIP BRKG', { Q200: 2, Q239: 1, Q201: -15, Q203: 0, Q204: 50, Q257: 5, Q256: 1 }));
    expect(seq(p)).toBe('드-5@1 절-4@1 드-10@1 절-9@1 드-15@1 절2@1 급50');
    // 가드: 207(칩 끊기 없음)은 그대로
    expect(seq(cyc(q(207, 'RIGID TAPPING NEW', { Q200: 2, Q239: 1, Q201: -15, Q203: 0, Q204: 50 })))).toBe('드-15@1 절2@1 급50');
  });

  it('옛 사이클 1·2·17: 이름과 값을 붙여 써도 읽고, 2의 F는 이송이다(전에는 깊이 0으로 구멍이 없고, F1000이 휴지 1,000초)', () => {
    const old = (sp: string): string => `CYCL DEF 1.0 PECKING\nCYCL DEF 1.1 SET UP${sp}2\nCYCL DEF 1.2 DEPTH${sp}-20\nCYCL DEF 1.3 PECKG${sp}8\nCYCL DEF 1.4 DWELL${sp}0.5\nCYCL DEF 1.5 F150`;
    for (const sp of ['', ' ']) {
      const p = cyc(old(sp));
      expect(seq(p), sp).toBe('드-8@150 급2 급-7.5 드-16@150 급2 급-15.5 드-20@150 급2');
      expect(p.stats.dwellTime, sp).toBeCloseTo(0.5, 9);
      const t = cyc(`CYCL DEF 2.0 TAPPING\nCYCL DEF 2.1 SET UP${sp}2\nCYCL DEF 2.2 DEPTH${sp}-20\nCYCL DEF 2.3 DWELL${sp}0.5\nCYCL DEF 2.4 F1000`);
      expect([seq(t), t.stats.dwellTime], sp).toEqual(['드-20@1000 절2@1000', 0.5]);
      expect(seq(cyc(`CYCL DEF 17.0 RIGID TAPPING\nCYCL DEF 17.1 SET UP${sp}2\nCYCL DEF 17.2 DEPTH${sp}-20\nCYCL DEF 17.3 PITCH${sp}+1`)), sp).toBe('드-20@1 절2@1');
    }
    // 전에 알리던 진짜: 깊이가 정말 없거나 0이면 여전히 알린다
    for (const d of ['', 'CYCL DEF 1.2 DEPTH', 'CYCL DEF 1.2 DEPTH0', 'CYCL DEF 1.2 DEPTH +0']) expect(cyc(`CYCL DEF 1.0 PECKING\nCYCL DEF 1.1 SET UP2\n${d}`).warnings.join(), d).toContain('드릴 사이클 깊이(Q201)가 0');
  });
});

describe('572차 Heidenhain M89·M140 — 손셈', () => {
  const D = (z: number): string => `CYCL DEF 200 DRILLING Q200=2 Q201=${z} Q206=100 Q202=10 Q210=0 Q203=+0 Q204=20 Q211=0`;
  const run = (body: string): NcProgram => parseHeidenhain(`0 BEGIN PGM M MM\n1 TOOL CALL 1 Z S1000 F100\n2 L X+0 Y+0 Z+50 R0 FMAX M3\n${body}\n99 END PGM M MM`);
  const at = (p: NcProgram): number[] => Array.from({ length: p.holes.count }, (_, i) => p.holes.top[i * 3]!);

  it('M89는 M99 블록·CYCL CALL POS·새 가공 사이클에서 꺼진다(전에는 뒤의 이동마다 구멍)', () => {
    expect(at(run(`${D(-10)}\nL X+10 FMAX M89\nL X+20 FMAX\nL X+30 FMAX M99\nL X+40 FMAX`))).toEqual([10, 20, 30]);
    expect(at(run(`${D(-10)}\nL X+10 FMAX M89\nCYCL CALL POS X+20 Y+0 Z+0 FMAX\nL X+30 FMAX`))).toEqual([10, 20]);
    expect(at(run(`${D(-10)}\nL X+10 FMAX M89\n${D(-5)}\nL X+20 FMAX\nL X+30 FMAX M99`))).toEqual([10, 30]);
    // 좌표 변환 정의는 가공 사이클이 아니라 그대로 켜져 있다
    expect(at(run(`${D(-10)}\nL X+10 FMAX M89\nCYCL DEF 7.0\nCYCL DEF 7.1 X+5\nL X+20 FMAX`))).toEqual([10, 25]);
  });

  it('M140 MB는 블록 처음에 공구 축으로 물러나고 뒤의 F는 그 이동에만(전에는 그리지 않고 다음 이송까지 바꿈). 기운 평면이면 그 공구 축으로', () => {
    const p = run('L Z+0 F100\nL X+10 F125 M140 MB 50 F750\nL X+20\nL X+30 M140 MB+5\nL X+40 M140 MB2 FMAX');
    expect(ends(p)).toEqual([[0, 0, 0], [0, 0, 50], [10, 0, 50], [20, 0, 50], [20, 0, 55], [30, 0, 55], [30, 0, 57], [40, 0, 57]]);
    expect(Array.from(p.moves.kind.slice(0, 8))).toEqual([1, 1, 1, 1, 0, 1, 0, 1]);
    expect(Array.from(p.moves.feed.slice(1, 4))).toEqual([750, 125, 125]);
    expect(p.warnings).toEqual([]);
    expect(ends(run('PLANE SPATIAL SPA+90 SPB+0 SPC+0 STAY\nL X+0 Y+0 Z+0 FMAX\nL M140 MB+10 F100')).slice(-1)).toEqual([[0, -10, 0]]);
    // 이동 한도까지(MB MAX)는 M91처럼 안전 높이, 값이 없으면 전처럼 알리기만
    const m = run('L Z+0 F100\nL M140 MB MAX\nL X+10 M140');
    expect(ends(m).map((e) => e[2])).toEqual([0, 75, 75]);
    expect(m.warnings.map((w) => w.split(':')[1]!.slice(0, 6))).toEqual([' M140 ', ' M140(']);
  });

  it('M91은 회전·기울인 평면 밖의 기계 축으로 간다(전에는 기계 Z로 올라가는 이동도 함께 돌아 옆으로 감)', () => {
    const go = (def: string): number[][] => ends(parseHeidenhain(`0 BEGIN PGM M MM\n1 TOOL CALL 1 Z S1000 F100\n2 L X+0 Y+0 Z+50 R0 FMAX M3\n${def}\nL X+10 Y+20 Z+0 FMAX\nL Z-5 R0 FMAX M91\nL X+30 FMAX M91\n9 END PGM M MM`, { machineOffset: [-100, -50, -200] }));
    expect(go('')).toEqual([[10, 20, 0], [10, 20, 195], [130, 20, 195]]);
    expect(go('CYCL DEF 10.0\nCYCL DEF 10.1 ROT+90')).toEqual([[-20, 10, 0], [-20, 10, 195], [130, 10, 195]]);
    expect(go('PLANE SPATIAL SPA+90 SPB+0 SPC+0 STAY')).toEqual([[10, 0, 20], [10, 0, 195], [130, 0, 195]]);
  });
});

describe('577차 Heidenhain LN — 3차원 공구 보정이 있는 직선', () => {
  const run = (...l: string[]): NcProgram => parseHeidenhain(['0 BEGIN PGM A MM', '1 TOOL CALL 1 Z S1000', '2 L X+0 Y+0 Z+50 R0 FMAX', ...l, '99 END PGM A MM'].join('\n'));
  it('끝점까지 이송으로 그리고(전에는 「알 수 없는 블록」으로 건너뜀), Q 값·증분·적지 않은 축·FMAX도 L과 같다', () => {
    // 설명서 174쪽 예의 꼴
    const p = run('3 LN X+31.737 Y+21.954 Z+33.165 NX+0.2637581 NY+0.0078922 NZ-0.8764339 F1000 M128');
    expect([ends(p).at(-1), p.moves.kind[p.moves.count - 1], p.moves.feed[p.moves.count - 1]]).toEqual([[31.737, 21.954, 33.165], MOVE_FEED, 1000]);
    expect(p.warnings.filter((w) => w.includes('LN'))).toEqual(['4번 줄: LN의 3차원 공구 보정(법선·델타 값)은 셈하지 않고 끝점까지 직선으로 그림']);
    const body = (k: string): string[] => ['3 Q1 = 7', `4 ${k} X+Q1 Y+5 F500`, `5 ${k} IX+3 Z-1`, `6 ${k} Z+50 FMAX`];
    const [a, b] = [run(...body('LN')), run(...body('L'))];
    expect([ends(a), [...a.moves.kind], [...a.moves.feed]]).toEqual([ends(b), [...b.moves.kind], [...b.moves.feed]]);
    expect(ends(a).slice(-3)).toEqual([[7, 5, 50], [10, 5, -1], [10, 5, 50]]);
  });
});
