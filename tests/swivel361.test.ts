// Siemens 기울인 평면 CYCLE800(361차 — 리드가 정한 주제: CYCLE800 기울인 평면, G68.2 길 다시 씀, 먼저 셈).
// 그 전까지는 「CYCLE800 기울인 평면은 지원하지 않음(변환 없이 그림)」 경고만 하고 뒤 이동을 작업 좌표 그대로(평평하게) 그렸다. 근거: SINUMERIK 840D sl/840D/840Di sl
// 사이클 프로그래밍 설명서 04/2006판(6FC5398-3BP10-0BA0) 3.16절 — 3-110(회전 앞 기준점 → 회전 → 회전 뒤 원점, 작업물 X·Y·Z 기준, 스윙 프레임은 시스템 프레임,
// 새 평면은 프로그램 프레임을 지움), 3-114(_ST 새·더하기 — 더하기는 그 사이 프로그램 프레임도 스윙 프레임에), 3-115(축별 = 앞 회전에서 이어, 입체 각 = Z 둘레 뒤 Y 둘레),
// 3-117(CYCLE800()은 스윙 프레임을 지움), 3-118~3-119(보기 2), 3-120~3-121(매개변수 차례·_MODE 비트 — 27 = zyx). 840D sl 프로그래밍 설명서 02/2011판 820쪽:
// 첫째 회전 _A·둘째 _B·셋째 _C. 투영 각·회전축 직접·공구 세우기·G18·G19의 입체 각·후퇴(_FR) 이동은 그리지 않음(README 361차)
import { describe, expect, it } from 'vitest';
import { FLAG_CYCLE, moveEnd, type NcProgram } from '../src/model';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';
import { languages, translate } from '../site/i18n.mjs';

type V = [number, number, number];
const run = (text: string): NcProgram => parseSiemens(makeSource(text), { initialPosition: [0, 0, 50], toolTable: { 1: { radius: 5 } } });
const warns = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''));
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const last = (p: NcProgram): number[] => moveEnd(p.moves, p.moves.count - 1).map(r3);
const cyc = (p: NcProgram): number[] => {
  const out: number[] = [];
  for (let i = 0; i < p.moves.count; i++) if (p.moves.flags[i]! & FLAG_CYCLE) out.push(i);
  return out;
};
const NOTE = 'CYCLE800: 기계 꼴(스윙 자료 _TC)을 몰라 기울인 평면은 작업 좌표만 돌려 그림 — 후퇴(_FR)·회전축 움직임은 그리지 않음';
const OFF = 'CYCLE800 기울인 평면은 지원하지 않음(변환 없이 그림)';
const head = 'G71 G17 G90 G94 T1 D1 S1000 M3 F100\nG0 X0 Y0 Z50\n';
const D = Math.PI / 180;
/** 축(0 X·1 Y·2 Z) 둘레 오른손 회전 */
const rot = (axis: number, deg: number, [x, y, z]: V): V => {
  const c = Math.cos(deg * D);
  const s = Math.sin(deg * D);
  if (axis === 0) return [x, c * y - s * z, s * y + c * z];
  if (axis === 1) return [c * x + s * z, y, -s * x + c * z];
  return [c * x - s * y, s * x + c * y, z];
};
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const R3 = (v: V): number[] => v.map(r3);
const P: V = [10, 20, 5];
const to = (call: string, more = ''): number[] => last(run(`${head}${call}\n${more}G1 X10 Y20 Z5\nM30`));

describe('CYCLE800 기울인 평면(361차)', () => {
  it('축별 xyz(_MODE 57): 둘째 회전 _B(Y 둘레 30도) — 뒤 이동이 기울인 평면 위로, 정해 그린 것 경고 한 줄(_ST 200000 = 새)', () => {
    const p = run(`${head}CYCLE800(1,"TC1",200000,57,0,0,0,0,30,0,0,0,0,-1,100,1)\nG1 X10 Y20 Z5\nM30`);
    expect(warns(p)).toEqual([NOTE]);
    expect(last(p)).toEqual(R3(rot(1, 30, P)));
  });

  it('축 차례는 _MODE 비트(1·0 = 첫째 회전 _A의 축·3·2 = _B·5·4 = _C): 27(zyx)이면 _A가 Z 둘레 — 각 회전은 앞 회전에서 이어', () => {
    const at = (mode: number, a: number, b: number, c: number): number[] => to(`CYCLE800(1,"",0,${mode},0,0,0,${a},${b},${c},0,0,0,-1)`);
    expect(at(27, 90, 0, 0)).toEqual(R3(rot(2, 90, P)));
    expect(at(57, 90, 0, 0)).toEqual(R3(rot(0, 90, P)));
    expect(at(57, 30, 45, 60)).toEqual(R3(rot(0, 30, rot(1, 45, rot(2, 60, P)))));
    expect(at(27, 30, 45, 60)).toEqual(R3(rot(2, 30, rot(1, 45, rot(0, 60, P)))));
    // 30 = 00 01 11 10: 회전 1 Y·회전 2 Z·회전 3 X
    expect(at(30, 30, 45, 60)).toEqual(R3(rot(1, 30, rot(2, 45, rot(0, 60, P)))));
  });

  it('기준점(_X0·_Y0·_Z0)은 회전 앞, 원점(_X1·_Y1·_Z1)은 회전 뒤 — 설명서 보기 2(3-118~3-119): 새 Y25·X 둘레 −15도 → 더하기 X40 Y30, 그 위 POCKET4', () => {
    const text = `${head}G57\nCYCLE800(1,"",0,57,0,0,0,0,0,0,0,0,0,1)\nCYCLE800(1,"",0,57,0,25,0,-15,0,0,0,0,0,-1)\nCYCLE800(1,"",1,57,0,0,0,0,0,0,40,30,0,1)\nG0 X0 Y0 Z10\n`;
    expect(last(run(`${text}M30`))).toEqual(R3(add([0, 25, 0], rot(0, -15, [40, 30, 10]))));
    const q = run(`${text}POCKET4(50,0,1,-15,20,0,0,4,0.5,0.5,1000,1000,0,11,,,,,)\nPOCKET4(50,0,1,-15,20,0,0,4,0,0,1000,1000,0,12,,,,,)\nM30`);
    // 사이클 이동 끝점을 스윙 프레임 안(프로그램 좌표)으로 되돌리면 중심 (0, 0)·반지름 20 안, 깊이 −15 ~ 후퇴 면 50
    const back = (w: number[]): V => {
      const v = rot(0, 15, [w[0]!, w[1]! - 25, w[2]!]);
      return [v[0] - 40, v[1] - 30, v[2]];
    };
    const pts = cyc(q).map((i) => back(moveEnd(q.moves, i)));
    expect(pts.length).toBeGreaterThan(10);
    for (const [x, y, z] of pts) {
      expect(Math.hypot(x, y)).toBeLessThanOrEqual(20 + 1e-6);
      expect(z).toBeGreaterThanOrEqual(-15 - 1e-6);
      expect(z).toBeLessThanOrEqual(50 + 1e-6);
    }
    // 가장 깊은 자리 = 거친 깎기 끝 _DP + _FALD(−14.5) — 둘째 줄(_VARI 12)은 _FAL·_FALD가 0이라 다듬을 몫이 없다(38차 POCKET4 길 그대로)
    expect(Math.min(...pts.map((v) => v[2]))).toBeCloseTo(-14.5, 6);
  });

  it('새(_ST 일의 자리 0)는 프로그램 프레임(TRANS)을 지우고, 그 뒤 TRANS는 기울인 평면 안에서(스윙 프레임이 바깥)', () => {
    expect(last(run(`${head}TRANS X100\nCYCLE800(1,"",0,57,0,0,0,0,30,0,0,0,0,-1)\nG1 X10 Y20 Z5\nM30`))).toEqual(R3(rot(1, 30, P)));
    expect(last(run(`${head}CYCLE800(1,"",0,57,0,0,0,0,30,0,0,0,0,-1)\nTRANS X10\nG1 X0 Y20 Z5\nM30`))).toEqual(R3(rot(1, 30, P)));
    // 새 평면을 다시 부르면 앞 평면 위에 쌓지 않는다
    expect(last(run(`${head}CYCLE800(1,"",0,57,0,0,0,0,30,0,0,0,0,-1)\nCYCLE800(1,"",0,57,0,0,0,0,30,0,0,0,0,-1)\nG1 X10 Y20 Z5\nM30`))).toEqual(R3(rot(1, 30, P)));
  });

  it('더하기(_ST 일의 자리 1)는 앞 스윙 프레임에 그 사이 프로그램 프레임(ATRANS)까지 넣어 더함 — 프레임을 두 번 쓰지 않음', () => {
    const p = run(`${head}CYCLE800(1,"",0,57,0,0,0,0,30,0,0,0,0,-1)\nATRANS X10\nCYCLE800(1,"",1,57,0,0,0,0,0,90,0,0,0,-1)\nG1 X10 Y20 Z5\nM30`);
    // 539차: 알림은 CYCLE800마다(전에는 처음 한 번만 — 둘째 줄로 갈 길이 없었다)
    expect(warns(p)).toEqual([`${NOTE} (모두 2번)`]);
    expect(p.warningItems!.map((w) => w.lines)).toEqual([[2, 4]]);
    expect(last(p)).toEqual(R3(rot(1, 30, add([10, 0, 0], rot(2, 90, P)))));
  });

  it('CYCLE800()은 스윙 프레임을 지움(3-117) — 프로그램 프레임은 그대로', () => {
    const p = run(`${head}CYCLE800(1,"",0,57,0,0,0,0,30,0,0,0,0,-1)\nTRANS X5\nCYCLE800()\nG1 X5 Y20 Z5\nM30`);
    expect(warns(p)).toEqual([NOTE]);
    expect(last(p)).toEqual([10, 20, 5]);
  });

  it('입체 각(_MODE 64 — 비트 7·6 = 01, G17): Z 둘레 _A 뒤 이어서 Y 둘레 _B', () => {
    const p = run(`${head}CYCLE800(1,"",0,64,0,0,0,90,30,0,0,0,0,-1)\nG1 X10 Y20 Z5\nM30`);
    expect(warns(p)).toEqual([NOTE]);
    expect(last(p)).toEqual(R3(rot(2, 90, rot(1, 30, P))));
  });

  it('기울인 평면 위 구멍(CYCLE81): 공구 축도 기울어 깊이가 평면 법선 쪽', () => {
    const p = run(`${head}CYCLE800(1,"",0,57,0,0,0,0,30,0,0,0,0,-1)\nG0 X0 Y0 Z10\nCYCLE81(10, 0, 2, -5)\nM30`);
    const ends = cyc(p).map((i) => moveEnd(p.moves, i).map(r3));
    expect(ends).toContainEqual(R3(rot(1, 30, [0, 0, -5])));
    // 모든 사이클 점이 기울인 공구 축(Y 둘레 30도로 돈 Z) 위 — 프로그램 X·Y = 0
    for (const [x, y, z] of ends) {
      expect(r3(x! * Math.cos(30 * D) - z! * Math.sin(30 * D))).toBe(0);
      expect(y).toBe(0);
    }
  });

  it('그리지 않는 것: 투영 각(비트 7·6 = 10)·회전축 직접(11)·공구 세우기(_ST 백의 자리 1)·축 코드 00에 각·_TC "0"·G18의 입체 각 — 경고만, 앞 평면 그대로', () => {
    const cases = [
      'CYCLE800(1,"",0,185,0,0,0,10,20,0,0,0,0,-1)',
      'CYCLE800(1,"",0,249,0,0,0,10,20,0,0,0,0,-1)',
      'CYCLE800(1,"",100,57,0,0,0,10,20,0,0,0,0,-1)',
      'CYCLE800(1,"",0,0,0,0,0,10,0,0,0,0,0,-1)',
      'CYCLE800(1,"0",0,57,0,0,0,10,20,0,0,0,0,-1)',
    ];
    for (const c of cases) {
      const p = run(`${head}${c}\nG1 X10 Y20 Z5\nM30`);
      expect(warns(p), c).toEqual([OFF]);
      expect(last(p), c).toEqual(P);
      // 앞 평면(Y 둘레 30도)은 그대로 남는다
      const q = run(`${head}CYCLE800(1,"",0,57,0,0,0,0,30,0,0,0,0,-1)\n${c}\nG1 X10 Y20 Z5\nM30`);
      expect(warns(q), c).toEqual([NOTE, OFF]);
      expect(last(q), c).toEqual(R3(rot(1, 30, P)));
    }
    const g18 = run('G71 G18 G90 G94 T1 D1 S1000 M3 F100\nG0 X0 Y0 Z50\nCYCLE800(1,"",0,64,0,0,0,90,30,0,0,0,0,-1)\nG1 X10 Y20 Z5\nM30');
    expect(warns(g18)).toEqual([OFF]);
    expect(last(g18)).toEqual(P);
  });

  it('정해 그린 것 경고는 네 언어로', () => {
    for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko')) expect(translate(NOTE, code), code).not.toMatch(/[가-힣]/);
  });
});
