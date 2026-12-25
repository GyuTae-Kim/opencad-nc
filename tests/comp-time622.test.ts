/**
 * 622차: 반경 보정을 켠 프로그램의 예상 시간 · 재생 시계 · 길이를 옮긴 길로 잰다(src/app/comp-time.ts). 답은 손셈이다: 40 × 20 네모를 F600(10 mm/초), 공구 반지름 5.
 * 표에서 지은 무작위 윤곽을, 옮긴 길을 보정 없이 적은 것과 견준 것은 README 622차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { asWritten, timeDoc } from '../src/app/comp-time';
import { createDoc, type NcDoc } from '../src/app/doc';
import { parseForView } from '../src/app/payload';
import type { NcOpenOptions } from '../src/app/protocol';

const open = (text: string, o: NcOpenOptions = {}, name = 'a.nc'): NcDoc => createDoc(name, text.length, parseForView(name, new TextEncoder().encode(text), { dialect: 'fanuc', ...o }));
const HEAD = 'G21 G90 G17 G54\nT1 M6 (T1 D10. FLAT END MILL)\nS1000 M3\nG10 L12 P1 R5.\nG0 X-30. Y-10. Z5.\nG1 Z0. F600\n';
const OUTER = 'G41 D1 G1 X0. Y0.\nY20.\nX40.\nY0.\nX0.\nG40 G1 X-30. Y-10.\nM30\n';
/** 줄(1부터)마다 걸린 시간 */
const lap = (d: NcDoc, line: number): number => {
  const { moves, timeline } = d.nc!;
  let sum = 0;
  for (let i = 0; i < moves.count; i++) if (moves.line[i] === line - 1) sum += timeline[i]! - (i ? timeline[i - 1]! : 0);
  return sum;
};
const laps = (d: NcDoc, ...lines: number[]): number[] => lines.map((l) => Number(lap(d, l).toFixed(3)));
/** 귀를 도는 반지름 5의 원호를 10 mm/초로 */
const EAR = (5 * Math.PI) / 2 / 10;
const three = (...v: number[]): number[] => v.map((x) => Number(x.toFixed(3)));

describe('622차: 보정으로 옮긴 길의 시간', () => {
  it('바깥 윤곽은 귀를 도는 만큼 길고 안쪽은 귀마다 짧다. 합 · 공구 · 장면의 표 · 재생 시계가 같은 시간이다', () => {
    const d = open(HEAD + OUTER);
    const was = d.nc!.stats.time;
    expect(laps(d, 8, 9, 10)).toEqual([2, 4, 2]);
    expect([timeDoc(d), timeDoc(d)]).toEqual([true, false]);
    expect(laps(d, 8, 9, 10)).toEqual(three(2 + EAR, 4 + EAR, 2 + EAR));
    const { stats, tools, timeline, compTime } = d.nc!;
    const shown = (d.scene.meta as { tools: { time: number }[] }).tools[0]!;
    for (const v of [stats.feedTime + stats.rapidTime, tools[0]!.time, shown.time, timeline.at(-1)!]) expect(v).toBeCloseTo(stats.time, 4);
    expect(tools[0]!.feedLength).toBeCloseTo(stats.feedLength, 6);
    expect(compTime).toMatchObject({ written: was, lost: false });
    expect([asWritten(d.nc!).stats.time, asWritten(d.nc!).tools[0]!.time]).toEqual([was, was]);
    const inner = open(`${HEAD}G0 X20. Y10.\nG42 D1 G1 X20. Y0.\nX0.\nY20.\nX40.\nY0.\nX20.\nG40 G1 Y10.\nM30\n`);
    timeDoc(inner);
    expect(laps(inner, 9, 10, 11, 12, 13)).toEqual([1.5, 1, 3, 1, 1.5]);
  });

  it('휴지와 역시간은 그대로 남고, 재생하던 자리는 같은 이동의 같은 데다', () => {
    const d = open(HEAD + OUTER.replace('X40.\n', 'X40.\nG4 P2000\n').replace('Y20.\n', 'G93 Y20. F30.\nG94 F600\n'));
    const { moves, timeline } = d.nc!;
    const i = [...moves.line].indexOf(9);
    d.playSec = timeline[i - 1]! + 0.25 * (timeline[i]! - timeline[i - 1]!);
    timeDoc(d);
    expect(laps(d, 8, 10)).toEqual(three(2, 4 + EAR + 2));
    const now = d.nc!.timeline;
    expect((d.playSec - now[i - 1]!) / (now[i]! - now[i - 1]!)).toBeCloseTo(0.25, 9);
  });

  it('얼마를 옮길지 모르면 적힌 길 그대로라고 말하고, 고르면 옮긴 길로, 되돌리면 처음 배열로', () => {
    const d = open((HEAD + OUTER).replace('G10 L12 P1 R5.\n', ''));
    const { timeline, stats } = d.nc!;
    timeDoc(d);
    expect([d.nc!.timeline === timeline, d.nc!.compTime]).toEqual([true, expect.objectContaining({ written: null, lost: true })]);
    d.compAs = 'outline';
    timeDoc(d);
    expect([d.nc!.stats.time > stats.time, d.nc!.compTime!.lost]).toEqual([true, false]);
    d.compAs = 'center';
    timeDoc(d);
    expect([d.nc!.timeline === timeline, d.nc!.stats === stats, d.nc!.compTime]).toEqual([true, true, expect.objectContaining({ written: null, lost: false })]);
  });

  it('보정이 없는 프로그램과 선반은 손대지 않는다', () => {
    for (const [text, o] of [[(HEAD + OUTER).replace('G41 D1 ', '').replace('G40 ', ''), {}], ['G21 T0101\nG0 X50. Z2.\nG42 G1 Z-20. F0.2\nX60.\nG40 X70.\nM30\n', { lathe: true }]] as const) {
      const d = open(text, o);
      const { timeline, stats, tools } = d.nc!;
      expect([timeDoc(d), d.nc!.timeline === timeline, d.nc!.stats === stats, d.nc!.tools === tools, d.nc!.compTime]).toEqual([false, true, true, true, undefined]);
    }
  });

  it('원호의 이송: Fanuc은 공구 중심에, Sinumerik은 처음부터 윤곽에 맞춘다(CFTCP면 중심에). Haas는 안쪽에서만 줄인다', () => {
    const ring = (dir: string): string => `${HEAD}G0 X0. Y-40.\nG41 D1 G1 X0. Y-20.\n${dir} X0. Y-20. I0. J20.\nG40 G1 X0. Y-40.\nM30\n`;
    const turn = (d: NcDoc, line: number): number => {
      timeDoc(d);
      return Math.round((lap(d, line) * 10) / (2 * Math.PI));
    };
    const sie = (more: string, dir: string): NcDoc => ({ ...open(`G71 G90 G17 G54 ${more}\nT1 D1 M6\nS1000 M3\nG0 X0 Y-40 Z5\nG1 Z0 F600 ; CFTCP\nG41 G1 X0 Y-20\n${dir} X0 Y-20 I0 J20\nG40 G1 X0 Y-40\n; T1 D10 END MILL\nM30\n`, { dialect: 'siemens' }, 'a.mpf'), compAs: 'outline' });
    const r = (d: NcDoc): number => d.nc!.compRuns![0]!.radius;
    expect([turn(open(ring('G2')), 9), turn(open(ring('G3')), 9), turn(open(ring('G2'), { dialect: 'haas' }), 9), turn(open(ring('G3'), { dialect: 'haas' }), 9)]).toEqual([25, 15, 25, 20]);
    expect(r(open(ring('G2')))).toBe(5);
    const at = [sie('', 'G2'), sie('', 'G3'), sie('CFTCP', 'G2'), sie('CFIN', 'G2'), sie('CFIN', 'G3')].map((d) => turn(d, 7));
    expect([at[0], at[1], at[2]! > 20, at[3] === at[2], at[4]]).toEqual([20, 20, true, true, 20]);
  });

  it('가속을 넣었으면 옮긴 길에서 다시 셈한다: 둥글게 도는 귀에서는 멈추지 않는다', () => {
    const d = open((HEAD + OUTER).replace(/F600/g, 'F6000'), { machine: { accelMm: [1000, 1000, 1000], cornerMm: 0 } } as never);
    const was = d.nc!.pace!.added;
    timeDoc(d);
    const { pace, stats, timeline } = d.nc!;
    expect(pace!.added).toBeLessThan(was * 0.8);
    expect(pace!.extra.reduce((a, v) => a + v, 0)).toBeCloseTo(pace!.added, 3);
    expect(timeline.at(-1)).toBeCloseTo(stats.time, 3);
  });
});
