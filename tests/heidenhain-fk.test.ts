import { describe, expect, it } from 'vitest';
import { ncCompPath } from '../src/comp';
import { parseHeidenhain } from '../src/heidenhain';
import { MOVE_ARC, moveEnd, type NcProgram } from '../src/model';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const ends = (p: NcProgram): number[][] => {
  const out: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) out.push(moveEnd(p.moves, i).map(r3));
  return out;
};
const pgm = (body: string): string => `0 BEGIN PGM T MM\n${body}\n99 END PGM T MM\n`;

describe('Heidenhain FK 자유 윤곽', () => {
  it('FL 끝점·방향+길이·방향+좌표, FCT 접원, FC 중심+끝점, FPOL 극좌표, 좌표 하나로 원과 만나는 점', () => {
    const p = parseHeidenhain(
      pgm(`1 TOOL DEF 1 L+0 R+5
2 TOOL CALL 1 Z S2000
3 L X+0 Y+0 Z-5 R0 F200
4 FL X+30 Y+0
5 FL AN+90 LEN 20
6 FL AN+180 X+10
7 FCT DR+ R10 X+0 Y+10
8 FC DR- CCX+0 CCY+0 X+10 Y+0
9 FPOL X+0 Y+0
10 FL PR+20 PA+45
11 FC DR+ CCX+0 CCY+0 X-14.1421356`),
    );
    expect(ends(p)).toEqual([
      [30, 0, -5],
      [30, 20, -5],
      [10, 20, -5],
      [0, 10, -5],
      [10, 0, -5],
      [14.142, 14.142, -5],
      [-14.142, 14.142, -5],
    ]);
    // FCT: 앞 요소(-X 방향)에 접하고 DR+ → 중심 (10, 10), 반시계 90도
    expect(p.moves.kind[3]).toBe(MOVE_ARC);
    const a = p.moves.arc[3]!;
    expect([r3(p.arcs.center[a * 3]!), r3(p.arcs.center[a * 3 + 1]!), r3(p.arcs.sweep[a]!)]).toEqual([10, 10, r3(Math.PI / 2)]);
    const b = p.moves.arc[4]!;
    expect(r3(p.arcs.sweep[b]!)).toBe(r3(-Math.PI / 2));
    // 좌표 하나: 반시계로 먼저 닿는 (−14.14, +14.14) — 45도에서 135도까지
    expect(r3(p.arcs.sweep[p.moves.arc[6]!]!)).toBe(r3(Math.PI / 2));
    expect(p.warnings).toEqual([]);
  });

  it('자료가 모자란 FK는 경고하고 그리지 않음, 상대 자료도 경고', () => {
    const p = parseHeidenhain(
      pgm(`1 L X+0 Y+0 Z+0 R0 F100
2 FL IX+5
3 FC DR+ R10 Y+5
4 FL X+10 Y+0 PDX+1
5 FSELECT 2`),
    );
    expect(ends(p)).toEqual([[10, 0, 0]]);
    expect(p.warnings.some((w) => w.includes('FL: 끝점을 정할 자료가 모자람'))).toBe(true);
    expect(p.warnings.some((w) => w.includes('FC: 원호 중심'))).toBe(true);
    expect(p.warnings.some((w) => w.includes('상대 자료'))).toBe(true);
    expect(p.warnings.some((w) => w.includes('FSELECT'))).toBe(true);
  });
});

/** 사이클 정의 + 호출(가운데 (50, 40), 윗면 0) */
const cyc = (n: number, qs: string, r = 5): NcProgram =>
  parseHeidenhain(
    pgm(`1 TOOL DEF 1 L+0 R+${r}
2 TOOL CALL 1 Z S3000 F500
3 L Z+50 R0 FMAX
4 L X+50 Y+40 R0 FMAX
5 CYCL DEF ${n} TEST ~
  ${qs.trim().split(/\s+/).join(' ~\n  ')}
6 CYCL CALL
7 L Z+100 FMAX`),
  );

describe('Heidenhain 밀링 사이클', () => {
  it('252 원 포켓: 공구 반지름 × 겹침 간격의 동심원, 깊이 단계마다', () => {
    const p = cyc(252, 'Q215=0 Q223=50 Q368=0 Q207=500 Q351=+1 Q201=-6 Q202=3 Q369=0 Q206=150 Q200=2 Q203=+0 Q204=50 Q370=1');
    // 438차: 넘김 간격 = Q370 × 공구 반지름(설명서 252 149쪽) — 반지름 5·고리 끝 20이라 고리 5·10·15·20 넷 × 층 둘(전에는 지름 간격 10·20 둘 × 층 둘 = 4)
    expect(p.arcs.count).toBe(8);
    for (let i = 0; i < p.arcs.count; i++) expect(r3(p.arcs.sweep[i]!)).toBe(r3(Math.PI * 2));
    expect(r3(p.feedBounds!.max[0])).toBe(70);
    expect(r3(p.feedBounds!.min[2])).toBe(-6);
    expect(r3(moveEnd(p.moves, p.moves.count - 1)[2])).toBe(100);
    expect(p.warnings).toEqual([]);
  });

  it('251 사각 포켓: 안쪽 고리에서 바깥으로, 마지막 고리는 둥근 모서리(Q220 − 공구 반지름)', () => {
    const p = cyc(251, 'Q215=0 Q218=60 Q219=40 Q220=10 Q368=0 Q224=0 Q367=0 Q207=500 Q351=+1 Q201=-5 Q202=5 Q369=0 Q206=150 Q338=0 Q200=2 Q203=+0 Q204=50 Q370=1');
    const fb = p.feedBounds!;
    expect([r3(fb.min[0]), r3(fb.max[0]), r3(fb.min[1]), r3(fb.max[1])]).toEqual([25, 75, 25, 55]);
    expect(p.arcs.count).toBe(4);
    // 위치 Q367=1(왼쪽 아래 모서리), 회전 Q224=90
    const q = cyc(251, 'Q218=60 Q219=40 Q220=0 Q224=90 Q367=1 Q201=-5 Q202=5 Q203=+0 Q200=2 Q204=50');
    const qb = q.feedBounds!;
    // 중심 = (50, 40) + R90·(30, 20) = (30, 70), 회전 뒤 반너비 (15, 25)
    expect([r3(qb.min[0]), r3(qb.max[0]), r3(qb.min[1]), r3(qb.max[1])]).toEqual([15, 45, 45, 95]);
  });

  it('208 보어 밀링: 나선(피치 Q334)으로 내려가 바닥 한 바퀴', () => {
    const p = cyc(208, 'Q200=2 Q201=-6 Q206=150 Q334=2 Q203=+0 Q204=50 Q335=20 Q351=+1');
    expect(p.arcs.count).toBe(2);
    expect(r3(p.arcs.sweep[0]!)).toBe(r3(Math.PI * 8));
    expect(r3(p.feedBounds!.max[0])).toBe(55);
    expect(r3(p.feedBounds!.min[2])).toBe(-6);
  });

  it('253 홈·256 사각 보스·257 원 보스·232 정면 밀링', () => {
    const slot = cyc(253, 'Q218=50 Q219=12 Q368=0 Q374=0 Q367=0 Q201=-3 Q202=3 Q203=+0 Q200=2 Q204=50');
    expect(slot.arcs.count).toBe(2);
    expect(r3(slot.feedBounds!.max[0])).toBe(70);
    const stud = cyc(257, 'Q223=40 Q222=50 Q368=0 Q207=500 Q351=+1 Q201=-4 Q202=4 Q206=150 Q200=2 Q203=+0 Q204=50 Q370=1');
    // 블랭크 반지름 25, 완성 20, 넘김 간격 5 → 완성 고리 하나(시계, 바깥 깎기). 568차: 전에는 블랭크에 닿기만 하는 반지름 30 고리가 하나 더 있었다
    expect(stud.arcs.count).toBe(1);
    expect(r3(stud.feedBounds!.max[0])).toBe(50 + 25 + 5 + 5 + 2);
    expect(stud.arcs.sweep[0]!).toBeLessThan(0);
    const rs = cyc(256, 'Q218=40 Q424=50 Q219=30 Q425=40 Q220=0 Q368=0 Q224=0 Q367=0 Q201=-4 Q202=4 Q203=+0 Q200=2 Q204=50');
    expect(rs.moves.count).toBeGreaterThan(10);
    const face = parseHeidenhain(
      pgm(`1 TOOL DEF 1 L+0 R+5
2 TOOL CALL 1 Z S3000 F500
3 L Z+50 R0 FMAX
4 CYCL DEF 232 FACE ~
  Q389=0 ~
  Q225=+0 ~
  Q226=+0 ~
  Q227=+0 ~
  Q386=-1 ~
  Q218=100 ~
  Q219=30 ~
  Q202=1 ~
  Q370=1 ~
  Q200=2 ~
  Q204=50
5 CYCL CALL`),
    );
    const ys = new Set<number>();
    for (let i = 0; i < face.moves.count; i++) if (r3(moveEnd(face.moves, i)[2]) === -1) ys.add(r3(moveEnd(face.moves, i)[1]));
    // 439차: 줄 간격 상한 = Q370 × 공구 반지름(설명서 266쪽 232 Q370) — 너비 30을 5씩 고르게(전에는 공구 지름 × Q370 = 10)
    expect([...ys].sort((a, b) => a - b)).toEqual([0, 5, 10, 15, 20, 25, 30]);
  });

  it('공구 반지름을 모르면 경고(반지름 0으로 그림)', () => {
    const p = parseHeidenhain(
      pgm(`1 TOOL CALL 7 Z S3000
2 L X+0 Y+0 Z+10 R0 FMAX
3 CYCL DEF 252 ~
  Q223=20 ~
  Q201=-2 ~
  Q203=+0
4 CYCL CALL`),
    );
    expect(p.warnings.some((w) => w.includes('공구 반지름을 몰라'))).toBe(true);
    expect(p.arcs.count).toBeGreaterThan(0);
  });
});

describe('Heidenhain LBL', () => {
  it('따옴표 표지 이름(빈칸), 앞쪽 표지 + LBL 0은 부프로그램 호출, REP 없는 앞쪽 표지는 경고', () => {
    const p = parseHeidenhain(
      pgm(`1 L X+0 Y+0 Z+0 R0 F100
2 LBL "MY SUB"
3 L IX+10
4 LBL 0
5 CALL LBL "MY SUB"
6 LBL 5
7 L IY+1
8 CALL LBL 5
9 CALL LBL 5 REP 2/2`),
    );
    // 2~4줄 한 번(그냥 지나감) + 부프로그램 호출 한 번, 6~8은 한 번, 9줄 REP 2 → 6~9 구간을 두 번 더
    expect(ends(p).map((e) => [e[0], e[1]])).toEqual([
      [10, 0],
      [20, 0],
      [20, 1],
      [20, 2],
      [20, 3],
    ]);
    expect(p.warnings.some((w) => w.includes('REP 없는 앞쪽 표지'))).toBe(true);
  });
});

describe('포켓·홈의 다듬질과 보스의 바퀴(568차 — 손셈)', () => {
  /** 바닥이 다른 높이마다 [높이, 이송, 그 높이에서 깎은 X 끝(공구 중심)] — 잇달아 같은 높이·이송이면 하나로 */
  const steps = (p: NcProgram): number[][] => {
    const out: number[][] = [];
    for (let i = 0; i < p.moves.count; i++) {
      if (p.moves.kind[i] === 0) continue;
      const [x, , z] = moveEnd(p.moves, i).map(r3) as [number, number, number];
      if (i && r3(moveEnd(p.moves, i - 1)[2]) !== z) continue;
      const f = p.moves.feed[i]!;
      const l = out.at(-1);
      if (l && l[0] === z && l[1] === f) l[2] = Math.max(l[2]!, x);
      else out.push([z, f, x]);
    }
    return out;
  };
  const Q0 = 'Q218=40 Q219=20 Q220=5 Q223=30 Q368=0.5 Q224=0 Q374=0 Q367=0 Q375=60 Q216=50 Q217=40 Q376=0 Q248=90 Q377=1 Q207=500 Q351=1 Q201=-4 Q202=2 Q369=0.2 Q206=150 Q338=0 Q200=2 Q203=0 Q204=50 Q370=1 Q385=300';
  const of = (n: number, over: Record<string, string>): NcProgram => cyc(n, Object.entries(over).reduce((s, [k, v]) => s.replace(new RegExp(`${k}=\\S+`), `${k}=${v}`), Q0) + (over.Q215 ? ` Q215=${over.Q215}` : ''));

  it('251·252: 거친 깎기는 바닥 여유 Q369만큼 위에서 멈추고, 벽 → 바닥을 Q385로 다듬는다 — 전에는 거친 깎기가 끝 깊이까지 갔고 바닥 다듬질이 없었다', () => {
    // 공구 반지름 5, 가운데 X50: 251 거친 고리 끝 50 + 20 − 5 − 0.5 = 64.5(벽 65), 252는 50 + 15 − 5 − 0.5 = 59.5(벽 60)
    expect(steps(of(251, {}))).toEqual([[-2, 500, 64.5], [-3.8, 500, 64.5], [-4, 300, 65], [-4, 500, 50]]);
    expect(steps(of(252, {}))).toEqual([[-2, 500, 59.5], [-3.8, 500, 59.5], [-4, 300, 60], [-4, 500, 50]]);
    // 거친 깎기만(Q215 = 1): 여유를 남기고 끝
    expect(steps(of(251, { Q215: '1' }))).toEqual([[-2, 500, 64.5], [-3.8, 500, 64.5]]);
    // 다듬질만(2): 벽을 Q338씩, 바닥 한 번 — 전에는 거친 깎기를 다 그렸다
    expect(steps(of(251, { Q215: '2', Q338: '3' }))).toEqual([[-3, 300, 65], [-4, 300, 65], [-4, 500, 50]]);
    expect(steps(of(251, { Q215: '2', Q368: '0' }))).toEqual([[-4, 300, 65], [-4, 500, 50]]);
    // 여유가 없으면 다듬질만은 할 일이 없다
    const none = of(251, { Q215: '2', Q368: '0', Q369: '0' });
    expect(none.warnings.filter((w) => w.includes('다듬질 여유(Q368·Q369)가 없어 그리지 않음')).length).toBe(1);
    expect(steps(none)).toEqual([]);
    // 여유 없는 거친 깎기 + 다듬질은 전과 같이 층마다 고리만
    expect(steps(of(251, { Q368: '0', Q369: '0' }))).toEqual([[-2, 500, 65], [-4, 500, 65]]);
  });

  it('253·254: 옆 여유를 벽 다듬질로 마저 깎고 바닥 여유도 — 전에는 253이 Q368만큼 좁은 홈으로 끝났다', () => {
    // 253: 길이 40·너비 20, 공구 5 — 가운데 선 끝 50 + 10, 거친 반너비 4.5, 벽 5
    expect(steps(of(253, {}))).toEqual([[-2, 500, 64.5], [-3.8, 500, 64.5], [-4, 300, 65]].map(([z, f]) => [z, f, 60]));
    const y = (p: NcProgram): number => r3(p.feedBounds!.max[1]);
    expect([y(of(253, {})), y(of(253, { Q215: '1' }))]).toEqual([45, 44.5]);
    expect(steps(of(254, {})).map((s) => s.slice(0, 2))).toEqual([[-2, 500], [-3.8, 500], [-4, 300]]);
    expect(steps(of(254, { Q215: '2', Q338: '2' })).map((s) => s.slice(0, 2))).toEqual([[-2, 300], [-4, 300]]);
  });

  it('256·257: 블랭크를 넘김 간격만큼 문 자리부터 돈다 — 전에는 아무것도 깎지 않는 바퀴가 층마다 하나 더', () => {
    // 한쪽 5 mm를 간격 5로: 층마다 완성 고리 하나. 한쪽 12 mm면 7·2·0 셋
    const stud = (q222: number): number => cyc(257, `Q223=40 Q222=${q222} Q368=0 Q207=500 Q351=+1 Q201=-4 Q202=4 Q206=150 Q200=2 Q203=+0 Q204=50 Q370=1`).arcs.count;
    expect([stud(50), stud(64), stud(40)]).toEqual([1, 3, 1]);
    const rect = cyc(256, 'Q218=40 Q424=50 Q219=30 Q425=40 Q220=0 Q368=0 Q224=0 Q367=0 Q207=500 Q351=1 Q201=-4 Q202=4 Q206=150 Q203=+0 Q200=2 Q204=50 Q370=1');
    expect(rect.arcs.count).toBe(4);
  });
});

describe('APPR·DEP 접근·이탈(568차 — iTNC 530 설명서의 꼴, 손셈)', () => {
  const run = (body: string[], r = 10): NcProgram => parseHeidenhain(pgm([`TOOL DEF 1 L+0 R+${r}`, 'TOOL CALL 1 Z S3000 F500', ...body].map((s, i) => `${i + 1} ${s}`).join('\n')));
  /** 이동마다 「급·절·호」 X,Y,Z @이송 */
  const mv = (p: NcProgram): string[] => ends(p).map((v, i) => `${'급절호드'[p.moves.kind[i]!]}${v.join(',')}@${p.moves.feed[i]}`);
  /** 공구 중심 길의 조각 끝점(직선은 X,Y, 호는 반지름·각도 함께) */
  const tool = (p: NcProgram): string[] => {
    const c = ncCompPath(p);
    return Array.from({ length: c.count }, (_, i) => {
      const q = [...c.points.slice(i * 6, i * 6 + 6)];
      const e = `${r3(q[3]!)},${r3(q[4]!)}`;
      return c.kind[i] ? `호${r3(Math.hypot(q[0]! - c.center[i * 3]!, q[1]! - c.center[i * 3 + 1]!))}/${r3((c.sweep[i]! * 180) / Math.PI)}→${e}` : e;
    });
  };
  const S = 'L X+60 Y+0 Z+0 R0 F800';
  const UP = 'L X+20 Y+60';

  it('LT·LN·CT: 다음 요소(위로)의 접선 뒤 LEN, 수직으로 LEN + 공구 반지름, 반지름 R·CCA 호 — 전에는 셋 다 끝점까지 직선', () => {
    const lt = run([S, 'APPR LT X+20 Y+20 LEN15 RR F100', UP]);
    expect(mv(lt)).toEqual(['절20,5,0@800', '절20,20,0@100', '절20,60,0@100']);
    expect(tool(lt)).toEqual(['30,5', '30,20', '30,60']);
    const ln = run([S, 'APPR LN X+20 Y+20 LEN15 RR F100', UP]);
    expect(mv(ln)).toEqual(['절45,20,0@800', '절20,20,0@100', '절20,60,0@100']);
    expect(tool(ln)).toEqual(['30,20', '30,60']);
    const ct = run([S, 'APPR CT X+20 Y+20 CCA 180 R+10 RR F100', UP]);
    expect(tool(ct)).toEqual(['50,20', '호10/-180→30,20', '30,60']);
    // R이 음수면 보정 반대쪽(소재 쪽) 호: 중심 (30 − 15, 20)
    expect(tool(run([S, 'APPR CT X+20 Y+20 CCA90 R-15 RR F100', UP]))).toEqual(['15,5', '호15/90→30,20', '30,60']);
    for (const p of [lt, ln, ct]) expect(p.warnings).toEqual([]);
  });

  it('공구 축 좌표는 PH에 평면으로 간 뒤, 앞 블록이 FMAX면 PH까지 급속', () => {
    const p = run(['L X+60 Y+0 Z+50 R0 FMAX', 'APPR LT X+20 Y+20 Z-10 LEN15 RR F100', UP]);
    expect(mv(p)).toEqual(['급20,5,50@500', '절20,5,-10@100', '절20,20,-10@100', '절20,60,-10@100']);
  });

  it('DEP LT·LN·CT: 좌표 없는 이탈을 그린다 — 전에는 이동이 하나도 없었다', () => {
    const tail = (dep: string): NcProgram => run(['L X+20 Y+0 Z+0 R0 F800', 'L X+20 Y+20 RR F100', dep, 'L Z+100 R0 FMAX']);
    expect(mv(tail('DEP LT LEN12.5 F100')).slice(1)).toEqual(['절20,32.5,0@100', '급20,32.5,100@100']);
    // 보정 쪽(오른쪽)으로 20 + 10
    expect(mv(tail('DEP LN LEN+20 F100')).slice(1)).toEqual(['절50,20,0@100', '급50,20,100@100']);
    const ct = tail('DEP CT CCA 180 R+8 F100');
    expect(mv(ct).slice(1)).toEqual(['호56,20,0@100', '급56,20,100@100']);
    expect(tool(ct)[1]).toBe('호8/-180→46,20');
    expect(ct.compRuns!.length).toBe(1);
    expect(ct.warnings).toEqual([]);
  });

  it('LCT(설명서 207쪽 프로그램): PS에서 곧게 와 반지름 5 호로 첫 요소에 접한다 — 보정 경로가 두 접점에서 곧게 이어진다', () => {
    const p = run(['L X-20 Y-20 Z-10 R0 F1000', 'APPR LCT X+5 Y+5 R5 RL F300', 'L Y+85', 'L X+95', 'L Y+5', 'L X+5', 'DEP LCT X-20 Y-20 R5 F1000']);
    const t = tool(p);
    // 접점: 중심 (−10, 5)·반지름 5에 (−20, −20)에서 그은 접선 — 45도 대칭이라 이탈은 X·Y를 바꾼 점
    expect(t.slice(0, 2)).toEqual(['-5.783,2.313', '호5/32.503→-5,5']);
    expect(t.slice(-2)).toEqual(['호5/32.503→2.313,-5.783', '-20,-20']);
    const [u, v] = [-5.783 + 10, 2.313 - 5];
    expect(Math.abs((-5.783 + 20) * u + (2.313 + 20) * v)).toBeLessThan(0.02);
    expect(p.warnings).toEqual([]);
    // 배율 0.5면 접근 호도 반으로(공구 반지름은 그대로)
    const half = run(['CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 0.5', 'L X-60 Y-20 Z-10 R0 F1000', 'APPR LCT X+5 Y+5 R5 RL F300', 'L Y+85']);
    expect(tool(half)[1]).toMatch(/^호2\.5\//);
  });

  it('다음 요소가 호·극좌표여도 그 시작 접선으로, 정하지 못하면 전처럼 곧게 그리고 알린다', () => {
    // (20, 20)에서 중심 (20, 50)의 반시계 호 → 시작 방향 +X
    const arc = run([S, 'APPR LT X+20 Y+20 LEN15 RL F100', '* - KONTUR', 'CC X+20 Y+50', 'C X+50 Y+50 DR+']);
    expect(mv(arc).slice(0, 2)).toEqual(['절5,20,0@800', '절20,20,0@100']);
    const polar = run(['CC X+0 Y+0', S, 'APPR PLT PR+30 PA+90 LEN15 RL F100', 'CP PA+180 DR+'], 5);
    expect(mv(polar).slice(0, 2)).toEqual(['절15,30,0@800', '절0,30,0@100']);
    const note = 'APPR·DEP(접근·이탈)는 끝점까지 직선으로 그림';
    for (const body of [
      [S, 'APPR LT X+20 Y+20 LEN15 RR F100', 'CALL LBL 1', 'STOP', 'LBL 1', 'LBL 0'],
      [S, 'APPR CT X+20 Y+20 CCA90 R+10 R0 F100', UP],
      [S, 'APPR LCT X+42 Y+0 R10 RR F100', UP],
      [S, 'APPR LT X+20 Y+20 RR F100', UP],
    ]) {
      const p = run(body);
      expect(p.warnings.filter((w) => w.includes(note)).length, body[1]).toBe(1);
      expect(mv(p)[0], body[1]).toBe(body[1]!.includes('X+42') ? '절42,0,0@100' : '절20,20,0@100');
    }
  });

  it('미리 읽기는 아무것도 남기지 않는다: 다음 블록의 M·이송·보정·극·경고가 제 줄에서 한 번만', () => {
    const p = run([S, 'APPR LT X+20 Y+20 LEN15 RR F100', 'CC X+20 Y+50', 'C X+20 Y+80 DR- F250 M8', 'L X+0 Z1E1']);
    expect(p.moves.feed[1]).toBe(100);
    expect(p.moves.feed[2]).toBe(250);
    expect(p.warnings.filter((w) => w.includes('Z1E1')).length).toBe(1);
    expect(mv(p).length).toBe(4);
  });
});
