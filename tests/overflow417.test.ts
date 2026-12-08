// 날 값은 유한한데 놓은 뒤(좌표계 원점 더함·회전·배율) 넘쳐 비유한이 되는 자리(417차 — 작업자가 고름: SKP 431차에서 온 꼴).
// NC 낱말에는 지수 꼴이 없어 1e308은 309자리 수로 쓴다(날 값은 유한 — 읽기의 Number.isFinite를 지난다).
// 시험으로 보니 첫 셈 0: Fanuc G52·G10 L2+G54·G92·G68·원호·구멍 사이클과 Siemens TRANS·SCALE 모두 놓은 좌표가 넘친 이동만
// 「좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음」으로 빼고 뒤 이동은 그린다 — 그림 상자·이송 상자·통계·원호·구멍에 NaN·Infinity 0.
// 그 동작을 가드로 굳힌다.
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { moveEnd, type NcProgram } from '../src/model';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';

/** 1e308 */
const BIG = '1' + '0'.repeat(308);
/** 1.7e308(45도 돌리면 두 축 합이 2.4e308 — 넘침) */
const BIG17 = '17' + '0'.repeat(307);
/** 1e300(배율) · 1e10(배율 뒤 1e310 — 넘침) */
const E300 = '1' + '0'.repeat(300);
const E10 = '1' + '0'.repeat(10);
const SKIP = '4번 줄: 좌표가 수가 아니거나 너무 커서 이 이동은 그리지 않음';

/** 이동 끝점 좌표 가운데 유한하지 않은 값 수 */
const badEnds = (p: NcProgram): number => {
  let n = 0;
  for (let i = 0; i < p.moves.count; i++) {
    const e = moveEnd(p.moves, i);
    for (let j = 0; j < 3; j++) if (!Number.isFinite(e[j])) n++;
  }
  return n;
};
/** 값 안의 유한하지 않은 수(배열·형식 배열·객체를 따라 내려감) */
const nonFinite = (v: unknown, depth = 0): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? 0 : 1;
  if (v === null || typeof v !== 'object' || depth > 6) return 0;
  if (ArrayBuffer.isView(v)) return Array.from(v as unknown as ArrayLike<number>).filter((x) => !Number.isFinite(x)).length;
  let n = 0;
  for (const x of Object.values(v as Record<string, unknown>)) n += nonFinite(x, depth + 1);
  return n;
};
const badText = (p: NcProgram): string[] => p.warnings.filter((w) => /NaN|Infinity/.test(w));

const fanuc = (t: string): NcProgram => parseGcode(makeSource(t));
const siemens = (t: string): NcProgram => parseSiemens(makeSource(t), {});

interface Case {
  name: string;
  run: () => NcProgram;
  /** 뺀 이동 뒤에 그린 이동까지의 그림 상자 큰 쪽(작은 쪽은 늘 [0, 0, 10]) */
  max: number[];
  /** 넘친 이동을 뺀 경고 글 */
  skip: string;
}
const cases: Case[] = [
  { name: 'Fanuc G52 큰 원점 + 큰 좌표', run: () => fanuc(`G90 G17 G21\nG0 X0 Y0 Z10\nG52 X${BIG}\nG1 X${BIG} F100\nG1 Y10\nM30`), max: [0, 10, 10], skip: SKIP },
  { name: 'Fanuc G10 L2 큰 G54 원점 + 큰 좌표', run: () => fanuc(`G90 G17 G21\nG10 L2 P1 X${BIG}\nG54 G0 X0 Y0 Z10\nG1 X${BIG} F100\nG1 Y10\nM30`), max: [0, 10, 10], skip: SKIP },
  { name: 'Fanuc G92 큰 좌표계 + 큰 좌표', run: () => fanuc(`G90 G17 G21\nG0 X0 Y0 Z10\nG92 X-${BIG}\nG1 X${BIG} F100\nG1 Y10\nM30`), max: [0, 10, 10], skip: SKIP },
  { name: 'Fanuc G68 45도 + 큰 좌표', run: () => fanuc(`G90 G17 G21\nG0 X0 Y0 Z10\nG68 X0 Y0 R45.\nG1 X${BIG17} Y${BIG17} F100\nG69\nG1 X10 Y10\nM30`), max: [10, 10, 10], skip: SKIP },
  { name: 'Fanuc G52 큰 원점 + 원호', run: () => fanuc(`G90 G17 G21\nG0 X0 Y0 Z10\nG52 X${BIG}\nG2 X${BIG} Y10 R5. F100\nG52 X0\nG1 Y20\nM30`), max: [0, 20, 10], skip: SKIP },
  { name: 'Fanuc G52 큰 원점 + 구멍 사이클', run: () => fanuc(`G90 G17 G21\nG0 X0 Y0 Z10\nG52 X${BIG}\nG81 X${BIG} Y0 Z-1 R1 F100\nG80\nG52 X0\nG1 Y20\nM30`), max: [0, 20, 10], skip: `${SKIP} (모두 4번)` },
  { name: 'Siemens TRANS 큰 원점 + 큰 좌표', run: () => siemens(`G90 G17 G71\nG0 X0 Y0 Z10\nTRANS X${BIG}\nG1 X${BIG} F100\nG1 Y10\nM30`), max: [0, 10, 10], skip: SKIP },
  { name: 'Siemens SCALE 큰 배율 + 좌표', run: () => siemens(`G90 G17 G71\nG0 X0 Y0 Z10\nSCALE X${E300}\nG1 X${E10} F100\nG1 Y10\nM30`), max: [0, 10, 10], skip: SKIP },
];

describe('날 값은 유한한데 놓은 뒤 넘치는 좌표(417차)', () => {
  it('놓은 이동 끝점·원호·구멍·그림 상자·통계가 모두 유한하고 경고 글에 NaN·Infinity가 없음', () => {
    const got = cases.map(({ name, run }) => {
      const p = run();
      return [name, badEnds(p), nonFinite([p.arcs, p.holes, p.bounds, p.feedBounds, p.stats]), badText(p).length];
    });
    expect(got).toEqual(cases.map(({ name }) => [name, 0, 0, 0]));
  });

  it.each(cases)('$name: 넘친 이동만 「읽을 수 없는」 꼴 경고 하나로 빼고 뒤 이동은 그림', ({ run, max, skip }) => {
    const p = run();
    expect(p.warnings).toContain(skip);
    expect(p.warnings.filter((w) => w.includes('좌표가 수가 아니거나 너무 커서'))).toHaveLength(1);
    expect(p.moves.count).toBe(1);
    expect(p.holes.line.length).toBe(0);
    expect(p.bounds).toEqual({ min: [0, 0, 10], max });
  });
});
