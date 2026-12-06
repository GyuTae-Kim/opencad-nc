// Siemens CYCLE98(나사 잇기, 375차): SINUMERIK 840D/840Di/810D/FM-NC 사이클 프로그래밍 설명서(04.00판) 4.8절 4-251~4-257쪽.
// 매개변수 차례(4-251)·차례(4-252 — 들어가는 길 시작으로 G0 → 거친 깎기 NRC번 → 다듬질 → 빈 패스 NID번, 나사 줄마다)·
// 사슬 점과 시작·끝 자리(4-253 — PO1 앞 APP·PO4 뒤 ROP, 가로 축 지름 바깥 1 mm)·IANG(4-254)·VARI(4-255, 알람 61002 4-256)·NUMT(4-256)를
// 설명서 예(4-257)와 합성 프로그램으로 본다. 마디 n의 피치 PP n·나가는 길의 피치·가로 나사 가름·물러나는 길은 정한 것(CYCLE97 꼴)
import { describe, expect, it } from 'vitest';
import { THREAD_PASS_MAX } from '../src/gcode';
import { FLAG_CYCLE, FLAG_PER_REV, MOVE_FEED, MOVE_RAPID, moveEnd, moveStart, type NcProgram } from '../src/model';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';
import { languages, translate } from '../site/i18n.mjs';

const run = (text: string): NcProgram => parseSiemens(makeSource(text), { lathe: true, initialPosition: [100, 0, 100] });
const NOTE = 'CYCLE98: 물러나는 길·측면 절입(IANG)·가로 나사 절입 쪽은 CYCLE97과 같게 정해 그림';
const warns = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, '')).filter((w) => !w.startsWith('지름·반지름 지정(DIAMON·DIAMOF) 전의 X'));
const r4 = (v: number): number => Math.round(v * 1e4) / 1e4 + 0;
const cyc = (p: NcProgram): number[] => {
  const out: number[] = [];
  for (let i = 0; i < p.moves.count; i++) if (p.moves.flags[i]! & FLAG_CYCLE) out.push(i);
  return out;
};
/** 패스마다 이어진 나사 이송의 점들 [X 반지름, Z](사이클 안 이송 직선을 이어 한 패스로) */
const passes = (p: NcProgram): number[][][] => {
  const out: number[][][] = [];
  let cur: number[][] | null = null;
  for (const i of cyc(p)) {
    if (p.moves.kind[i] !== MOVE_FEED) {
      cur = null;
      continue;
    }
    if (!cur) {
      const s = moveStart(p.moves, i);
      cur = [[r4(s[0]!), r4(s[2]!)]];
      out.push(cur);
    }
    const e = moveEnd(p.moves, i);
    cur.push([r4(e[0]!), r4(e[2]!)]);
  }
  return out;
};

/** 설명서 예(4-257쪽): 원통 나사로 시작하는 사슬(Ø30 Z0~−30 → Ø36 Z−60 → Ø50 Z−80), 수직 절입, FAL·NSP 없음, 거친 5번 + 빈 1번, 바깥·같은 단면 */
const EX = `G71 G18 G90 DIAMON
N10 G95 T5 D1 S1000 M4
N20 G0 X40 Z10
N30 CYCLE98(0, 30, -30, 30, -60, 36, -80, 50, 10, 10, 0.92, , , , 5, 1, 1.5, 2, 2, 3, 1)
N40 G0 X55
N50 Z10
N60 X40
N70 M30`;
/** 예의 한 패스(깊이 d): Z10(APP)에서 Z−90(ROP — 끝 마디 기울기 7/−20으로 늘임, 반지름 28.5)까지 */
const exPass = (d: number): number[][] => [
  [r4(15 - d), 10],
  [r4(15 - d), 0],
  [r4(15 - d), -30],
  [r4(18 - d), -60],
  [r4(25 - d), -80],
  [r4(28.5 - d), -90],
];
const T30 = Math.tan(Math.PI / 6);

describe('Siemens CYCLE98 — 설명서 예(4-257쪽)', () => {
  it('거친 깎기 5번(같은 단면 — 깊이 ∝ √k) + 빈 패스 1번, 패스마다 사슬 네 점을 따라 들어가는 길·나가는 길까지 깎는다', () => {
    const p = run(EX);
    const d = [...[1, 2, 3, 4, 5].map((k) => 0.92 * Math.sqrt(k / 5)), 0.92];
    expect(passes(p)).toEqual(d.map(exPass));
    expect(warns(p)).toEqual([NOTE]);
  });

  it('시작 자리(지름 + 1 mm, PO1 + APP)로 G0, 패스마다 깊이로 G0 → 나사 이송 다섯 → 바깥 1 mm로 G0, 끝나면 시작 자리', () => {
    const p = run(EX);
    const ids = cyc(p);
    expect(p.moves.kind[ids[0]!]).toBe(MOVE_RAPID);
    expect(moveEnd(p.moves, ids[0]!).map(r4)).toEqual([16, 0, 10]);
    expect(ids.slice(1, 8).map((i) => p.moves.kind[i])).toEqual([MOVE_RAPID, MOVE_FEED, MOVE_FEED, MOVE_FEED, MOVE_FEED, MOVE_FEED, MOVE_RAPID]);
    expect(moveEnd(p.moves, ids[7]!).map(r4)).toEqual([29.5, 0, -90]);
    expect(moveEnd(p.moves, ids[ids.length - 1]!).map(r4)).toEqual([16, 0, 10]);
    // 사이클 뒤 N40~N60(지름)
    expect(moveEnd(p.moves, p.moves.count - 1).map(r4)).toEqual([20, 0, 10]);
  });

  it('나사 이송은 마디마다 피치(PP1 1.5 · PP2 2 · PP3 2)를 회전당 이송으로 — 들어가는 길은 PP1, 나가는 길은 끝 마디 피치', () => {
    const p = run(EX);
    const feeds = cyc(p).filter((i) => p.moves.kind[i] === MOVE_FEED);
    expect(feeds.length).toBe(30);
    for (let k = 0; k < feeds.length; k++) {
      const i = feeds[k]!;
      expect(p.moves.feed[i]).toBeCloseTo([1.5, 1.5, 2, 2, 2][k % 5]!, 6);
      expect(p.moves.flags[i]! & FLAG_PER_REV).toBe(FLAG_PER_REV);
    }
  });
});

describe('Siemens CYCLE98 — 꼴', () => {
  const prog = (call: string): string => `G71 G18 G90 G95 DIAMON\nT1 D1\nS500 M3\nG0 X60 Z20\n${call}\nG0 X100\nM30`;
  /** 원통(Ø20 Z0~−10) → 테이퍼(Ø24 Z−20) → 원통(Z−30), 바깥 나사의 한 패스 */
  const chain = (d: number): number[][] => [
    [r4(10 - d), 2],
    [r4(10 - d), 0],
    [r4(10 - d), -10],
    [r4(12 - d), -20],
    [r4(12 - d), -30],
    [r4(12 - d), -32],
  ];

  it('같은 절입(VARI 1): 여유를 뺀 깊이를 NRC번 같게, 다듬질 한 번(TDEP)', () => {
    const p = run(prog('CYCLE98(0, 20, -10, 20, -20, 24, -30, 24, 2, 2, 1, 0.2, , , 2, 0, 1, 1.5, 2, 1, 1)'));
    expect(passes(p)).toEqual([0.4, 0.8, 1].map(chain));
    expect(warns(p)).toEqual([NOTE]);
  });

  it('안나사(VARI 2)는 양의 쪽으로 절입하고 시작 자리는 지름에서 1 mm 안쪽', () => {
    const p = run(prog('CYCLE98(0, 20, -10, 20, -20, 24, -30, 24, 2, 2, 1, , , , 2, 0, 1, 1.5, 2, 2, 1)'));
    expect(passes(p).map((t) => t[0]![0])).toEqual([10.5, 11]);
    expect(moveEnd(p.moves, cyc(p)[0]!).map(r4)).toEqual([9, 0, 2]);
  });

  it('같은 마디는 건너뛰고(PP3 없어도 됨) 나가는 길은 끝 마디 기울기로 늘인다', () => {
    const p = run(prog('CYCLE98(0, 20, -10, 20, -20, 24, -20, 24, 2, 2, 1, , , , 1, 0, 1, 1.5, , 1, 1)'));
    expect(passes(p)).toEqual([
      [
        [9, 2],
        [9, 0],
        [9, -10],
        [11, -20],
        [11.4, -22],
      ],
    ]);
    expect(warns(p)).toEqual([NOTE]);
  });

  it('IANG 음수는 원통 사슬에서 거친 깎기마다 양 측면 번갈아(빈 패스는 가운데), 테이퍼가 있으면 한쪽 측면', () => {
    const alt = run(prog('CYCLE98(0, 20, -10, 20, -20, 20, -30, 20, 2, 2, 1, , -30, , 2, 1, 1, 1, 1, 1, 1)'));
    // 깎는 방향 −Z: 첫 패스는 −Z 쪽, 둘째는 +Z 쪽, 빈 패스는 옮기지 않음
    expect(passes(alt).map((t) => t[0]![1])).toEqual([r4(2 - 0.5 * T30), r4(2 + T30), 2]);
    const cone = run(prog('CYCLE98(0, 20, -10, 20, -20, 24, -30, 24, 2, 2, 1, , -30, , 2, 1, 1, 1, 1, 1, 1)'));
    expect(passes(cone).map((t) => t[0]![1])).toEqual([r4(2 - 0.5 * T30), r4(2 - T30), r4(2 - T30)]);
  });

  it('NUMT줄이면 온 차례를 줄마다 되풀이한다', () => {
    const one = passes(run(prog('CYCLE98(0, 20, -10, 20, -20, 24, -30, 24, 2, 2, 1, 0.2, , , 2, 0, 1, 1.5, 2, 1, 1)')));
    const two = passes(run(prog('CYCLE98(0, 20, -10, 20, -20, 24, -30, 24, 2, 2, 1, 0.2, , , 2, 0, 1, 1.5, 2, 1, 2)')));
    expect(two).toEqual([...one, ...one]);
  });

  it('가로 나사(PO1 → PO4 기울기 45도 넘음)는 X로 깎고 Z로 절입한다(바깥은 −Z)', () => {
    const p = run(prog('CYCLE98(0, 20, 0, 40, -2, 60, -2, 80, 2, 2, 1, , , , 1, 0, 2, 2, 2, 1, 1)'));
    expect(passes(p)).toEqual([
      [
        [8, -1],
        [10, -1],
        [20, -1],
        [30, -3],
        [40, -3],
        [42, -3],
      ],
    ]);
    expect(moveEnd(p.moves, cyc(p)[0]!).map(r4)).toEqual([8, 0, 1]);
  });
});

describe('Siemens CYCLE98 — 알람과 안전장치', () => {
  const prog = (call: string): string => `G71 G18 G90 G95 DIAMON\nT1 D1\nS500 M3\nG0 X60 Z20\n${call}\nG0 X100\nM30`;
  const w = (call: string): string[] => warns(run(prog(call)));

  it('VARI가 1~4가 아니면(알람 61002), 깊이·쓰는 마디의 피치가 없거나 점이 하나뿐이면 그리지 않는다', () => {
    expect(w('CYCLE98(0, 20, -10, 20, -20, 24, -30, 24, 2, 2, 1, , , , 1, 0, 1, 1, 1, 5, 1)')).toEqual(['CYCLE98: 가공 종류(VARI = 5)가 맞지 않음 — 그리지 않음']);
    expect(w('CYCLE98(0, 20, -10, 20, -20, 24, -30, 24, 2, 2, 1, , , , 1, 0, 1, 1, 1, , 1)')).toEqual(['CYCLE98: 가공 종류(VARI = 0)가 맞지 않음 — 그리지 않음']);
    expect(w('CYCLE98(0, 20, -10, 20, -20, 24, -30, 24, 2, 2, , , , , 1, 0, 1, 1, 1, 1, 1)')).toEqual(['CYCLE98: TDEP 값이 없어 해석하지 못함']);
    expect(w('CYCLE98(0, 20, -10, 20, -20, 24, -30, 24, 2, 2, 1, , , , 1, 0, 1, , 2, 1, 1)')).toEqual(['CYCLE98: PP2 값이 없어 해석하지 못함']);
    expect(w('CYCLE98(0, 20, 0, 20, 0, 20, 0, 20, 2, 2, 1, , , , 1, 0, 1, 1, 1, 1, 1)')).toEqual(['CYCLE98: 꼭짓점이 1개뿐이라 경로를 그리지 못함']);
    for (const c of ['CYCLE98(0, 20, -10, 20, -20, 24, -30, 24, 2, 2, 1, , , , 1, 0, 1, 1, 1, 5, 1)', 'CYCLE98(0, 20, -10, 20, -20, 24, -30, 24, 2, 2, 1, , , , 1, 0, 1, , 2, 1, 1)'])
      expect(cyc(run(prog(c)))).toEqual([]);
  });

  it(`패스가 ${THREAD_PASS_MAX}번을 넘으면 그 뒤를 건너뛴다`, () => {
    const cap = run(prog('CYCLE98(0, 20, -10, 20, -20, 24, -30, 24, 2, 2, 1, , , , 100000, 0, 1, 1, 1, 1, 1)'));
    expect(passes(cap).length).toBe(THREAD_PASS_MAX);
    expect(warns(cap)).toContain(`CYCLE98: 패스가 ${THREAD_PASS_MAX}번을 넘어 그 뒤 패스는 건너뜀`);
  });

  it('새 경고가 네 언어로 한국어 없이 옮겨진다', () => {
    const texts = [NOTE, `CYCLE98: 패스가 ${THREAD_PASS_MAX}번을 넘어 그 뒤 패스는 건너뜀`, 'CYCLE98: 가공 종류(VARI = 5)가 맞지 않음 — 그리지 않음', 'CYCLE98: PP2 값이 없어 해석하지 못함', 'CYCLE98: 꼭짓점이 1개뿐이라 경로를 그리지 못함'];
    for (const t of texts) for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko')) expect(translate(t, code), `${code}: ${t}`).not.toMatch(/[가-힣]/);
    expect(translate(NOTE, 'en')).toBe('CYCLE98: the retraction path, flank infeed (IANG) and the infeed side of face threads are drawn as decided for CYCLE97');
  });
});
