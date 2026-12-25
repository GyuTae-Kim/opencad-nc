/**
 * 607차: 가속과 감속을 넣은 시간(src/pace.ts). 답은 손셈이다(100 mm/s · 1,000 mm/s²면 가속 하나에 0.1초와 5 mm).
 * 무작위 길을 가는 걸음의 다른 셈과 견준 것은 README 개발 607차 문단에 적었다(저장소 밖).
 */
import { describe, expect, it } from 'vitest';
import { chainNcFiles, parseNcFile } from '../src/index';
import { ncTimeline, type NcMachineOptions, type NcProgram } from '../src/model';
import { cutSpeeds } from '../src/sim/load';

const M = (a: number | (number | null)[], cornerMm: number, more: NcMachineOptions = {}): NcMachineOptions => ({ accelMm: typeof a === 'number' ? [a, a, a] : a, cornerMm, ...more });
const read = (text: string | Uint8Array, machine?: NcMachineOptions, o: object = {}, name = 'a.nc'): NcProgram => {
  const r = parseNcFile(name, text, { gcode: { initialPosition: [0, 0, 0], ...(machine ? { machine } : {}), ...o }, heidenhain: machine ? { machine } : {} });
  if (!('program' in r)) throw new Error('프로그램이 아님');
  return r.program;
};
const HEAD = 'G21 G17 G90 G54\n';
const time = (body: string, machine?: NcMachineOptions, o: object = {}): number => read(HEAD + body, machine, o).stats.time;
/** 이름, 셈한 값, 손셈 가운데 어긋난 것 */
const off = (rows: [string, number, number][]): unknown[] => rows.filter(([, got, want]) => !(Math.abs(got - want) < 1e-4 * Math.max(1, want)));

describe('이동 하나와 귀', () => {
  it('곧은 길 · 닿지 못하는 짧은 길 · 축마다 다른 가속도 · 원과 나선 · 급속 · 인치 · G93 · G95', () => {
    expect(
      off([
        ['곧은 100', time('G1 X100 F6000', M(1000, 0)), 1.1],
        ['짧은 4는 세모', time('G1 X4 F6000', M(1000, 0)), 2 * Math.sqrt(4 / 1000)],
        ['비스듬히: 모자란 Y가 정함(400 ÷ 0.8)', time('G1 X60 Y80 F6000', M([1000, 400, 100], 0)), 1.2],
        ['빈 Y · Z는 X와 같음', time('G1 Y100 F6000', M([1000, null, null], 0)), 1.1],
        ['원 R10은 100 mm/s로 묶임', time('G2 X0 Y0 I10 J0 F12000', M(1000, 0)), (20 * Math.PI) / 100 + 0.1],
        ['원 R100은 그대로', time('G2 X0 Y0 I100 J0 F6000', M(1000, 0)), 2 * Math.PI + 0.1],
        ['45도 나선', time(`G2 X0 Y0 Z${-20 * Math.PI} I10 J0 F1200`, M(1000, 0)), Math.PI * Math.SQRT2 + 20 / (1000 * Math.SQRT2)],
        ['급속', time('G0 X100', M(1000, 0)), 0.6 + 1 / 6],
        ['축마다 따로 가는 급속은 늦은 Y', time('G0 X100 Y30', M([1000, 100, 1000], 0.05, { dogleg: true })), 2 * Math.sqrt(0.3)],
        ['인치', read('G20 G17 G90 G54\nG1 X100 F240', M(25.4, 0)).stats.time, 25 + 4],
        ['G95', time('S3000 M3 G95 G1 X10 F0.1', M(100, 0)), 2.05],
        ['G93', time('G93 G1 X100 F60', M(1000, 0)), 1.1],
      ]),
    ).toEqual([]);
  });

  it('귀: 폭이 0이면 멈추고, 있으면 그 안의 원호로 돈다. 곧게 이어지면 그대로 지나고, 이송이 다르면 느린 쪽으로 지난다', () => {
    // r = δ cos45° ÷ (1 − cos45°), v² = a r
    const v = Math.sqrt((1000 * 0.05 * Math.SQRT1_2) / (1 - Math.SQRT1_2));
    expect(
      off([
        ['폭 0', time('G1 X50 F6000\nY50', M(1000, 0)), 1.2],
        ['폭 0.05', time('G1 X50 F6000\nY50', M(1000, 0.05)), 1 + (1e4 + (100 - v) ** 2) / 1e5],
        ['곧게', time('G1 X50 F6000\nX100', M(1000, 0)), 1.1],
        ['되돌아옴', time('G1 X50 F6000\nX0', M(1000, 0.3)), 1.2],
        ['느려짐', time('G1 X50 F6000\nX100 F3000', M(1000, 0.05)), 1.5 + (1e4 + 2500) / 2e5 + 2500 / 1e5],
      ]),
    ).toEqual([]);
  });

  it('원을 잘게 나눈 길은 원의 시간으로 가고(빨라지지 않는다), 성기게 나누면 귀가 폭에 묶여 더 걸린다', () => {
    const at = (n: number): string => Array.from({ length: n }, (_, k) => `G1 X${(20 * Math.sin((2 * Math.PI * (k + 1)) / n)).toFixed(6)} Y${(20 - 20 * Math.cos((2 * Math.PI * (k + 1)) / n)).toFixed(6)} F20000`).join('\n');
    const round = time('G3 X0 Y0 I0 J20 F20000', M(1000, 0.05));
    const [rough, fine] = [24, 360].map((n) => time(at(n), M(1000, 0.05)));
    expect([fine! / round > 0.99 && fine! <= round, rough! / round > 1.3]).toEqual([true, true]);
  });

  it('609차: 반올림만큼 꺾인 자리는 귀가 아니다. 곧은 선은 몇으로 나눠 적어도 한 이동의 시간이고, 접하는 원호 앞뒤에서도 서지 않는다', () => {
    const line = (n: number, d: number, w: number, head = ''): number =>
      time(head + Array.from({ length: n }, (_, k) => `G1 X${+((70 * (k + 1)) / n).toFixed(d)} Y${+((23.4567 * (k + 1)) / n).toFixed(d)} F6000`).join('\n'), M(1000, w), { dialect: 'fanuc' });
    const rows = [2, 3, 4].flatMap((d) => [3, 40].flatMap((n) => [0, 0.02].flatMap((w) => ['', 'G68 X0 Y0 R37\n'].map((head): [string, number, number] => [`자릿수 ${d} · ${n}조각 · 폭 ${w} · ${head}`, line(n, d, w, head), line(1, d, w, head)]))));
    rows.push(['원호에 접함', time('G1 X47.766 Y14.776 F6000\nG3 X54.364 Y27.285 R10\nG1 X39.588 Y75.052', M(1000, 0)), 0.09553 + 1 + 0.05 * Math.PI]);
    expect(off(rows)).toEqual([]);
  });

  it('609차: 자릿수로는 곧은 선과 가를 수 없을 만큼 잘게 나눈 원도 원의 시간으로 간다. 반올림보다 크게 꺾인 자리에서는 전처럼 멈춘다', () => {
    const round = (R: number, n: number, d: number): string => Array.from({ length: n }, (_, k) => `G1 X${+(R * Math.sin((2 * Math.PI * (k + 1)) / n)).toFixed(d)} Y${+(R - R * Math.cos((2 * Math.PI * (k + 1)) / n)).toFixed(d)} F20000`).join('\n');
    const rows = ([[1, 400, 3], [5, 400, 2]] as const).map(([R, n, d]) => time(round(R, n, d), M(1000, 0)) / time(`G3 X0 Y0 I0 J${R} F20000`, M(1000, 0)));
    expect(rows.filter((r) => Math.abs(r - 1) > 0.01)).toEqual([]);
    expect(off([['0.01 mm 꺾임', time('G1 X50.000 F6000\nX100 Y0.010', M(1000, 0)), 1.2], ['정수로 적은 글에는 반올림이 없음', time('G1 X500 F6000\nX1000 Y1', M(1000, 0)), 10.2]])).toEqual([]);
  });

  it('기울인 평면의 원과 스플라인은 조각으로 나눠 쌓아도 한 곡선이다: 폭이 0이어도 조각마다 멈추지 않는다', () => {
    const tilted = read(`${HEAD}G68.2 X0 Y0 Z0 I0 J30 K0\nG53.1\nG0 X0 Y0 Z0\nG2 X0 Y0 I10 J0 F12000`, M(1000, 0), { dialect: 'fanuc' });
    expect(tilted.moves.count).toBeGreaterThan(50);
    expect(off([['기울인 원', tilted.stats.time, (20 * Math.PI) / 100 + 0.1]])).toEqual([]);
    const spline = read('G21 G90 G17\nG0 X0 Y0\nF600\nG5.2 X0 Y10 P1 L3\nX10 Y20 P1\nX20 Y20 P1\nX30 Y10 P1\nG5.3', M(1000, 0), { dialect: 'linuxcnc' });
    expect(spline.pace!.added).toBeLessThan(0.05);
  });
});

describe('멈추는 자리', () => {
  it('휴지 · M0 · 공구 교환 · 정확한 정지(방언마다)에서 0이 되고, G64부터는 다시 이어 간다', () => {
    const two = 'G1 X50 F6000\nX100';
    const m = M(1000, 0.05);
    expect(
      off([
        ['휴지', time('G1 X50 F6000\nG4 P2000\nX100', m, { dialect: 'fanuc' }), 3.2],
        ['M0', time('G1 X50 F6000\nM0\nX100', m), 1.2],
        ['공구 교환', time('T1 M6\nG1 X50 F6000\nT2 M6\nX100', M(1000, 0.05, { toolChangeSec: 5 })), 11.2],
        ['G61', time(`G61 ${two}`, m, { dialect: 'fanuc' }), 1.2],
        ['G61 뒤의 G64', time('G61 G1 X50 F6000\nG64 X100\nX150', m, { dialect: 'fanuc' }), 1.7],
        ['G9는 한 블록', time('G9 G1 X50 F6000\nX100\nX150', m, { dialect: 'haas' }), 1.7],
        ['GRBL의 G61은 여느 때와 같음', time(`G61 ${two}`, m, { dialect: 'grbl' }), 1.1],
        ['LinuxCNC G61은 곧으면 지나감', time(`G61 ${two}`, m, { dialect: 'linuxcnc' }), 1.1],
        ['LinuxCNC G61의 귀', time('G61 G1 X50 F6000\nY50', m, { dialect: 'linuxcnc' }), 1.2],
        ['LinuxCNC G61.1', time(`G61.1 ${two}`, m, { dialect: 'linuxcnc' }), 1.2],
        ['Siemens G60', time(`G60 ${two}`, m, { dialect: 'siemens' }), 1.2],
        ['Siemens G9', time('G9 G1 X50 F6000\nX100\nX150', m, { dialect: 'siemens' }), 1.7],
        ['Siemens G641', time('G60 G1 X50 F6000\nG641 X100\nX150', m, { dialect: 'siemens' }), 1.7],
      ]),
    ).toEqual([]);
  });
});

describe('합과 나머지', () => {
  const TEXT = `${HEAD}T1 M6\nG0 X10\nG1 Y20 F900\nT2 M6\nG2 X30 Y0 I10 J-10\nG4 P100\nG1 X0\nM30`;
  /** 이동 · 공구 · 갈래의 합이 예상 시간과 같은가 */
  const agree = (p: NcProgram): boolean => {
    const t = p.stats;
    const tl = ncTimeline(p);
    return [tl[tl.length - 1]!, p.tools.reduce((s, x) => s + x.time, 0), t.rapidTime + t.feedTime + t.dwellTime + t.toolChangeTime].every((v) => Math.abs(v - t.time) < 1e-4);
  };

  it('이동마다의 시간 · 공구의 시간 · 이송과 급속의 합이 모두 예상 시간과 같다. 가속도나 폭을 주지 않으면 전과 같다', () => {
    const plain = read(TEXT);
    const paced = read(TEXT, M(1000, 0.02));
    expect([agree(plain), agree(paced), paced.stats.time - plain.stats.time > 0.1]).toEqual([true, true, true]);
    expect(paced.pace!.added).toBeCloseTo(paced.stats.time - plain.stats.time, 9);
    for (const half of [{ accelMm: [1000, 1000, 1000] }, { cornerMm: 0.1 }, { accelMm: [1000, 0, 1000], cornerMm: 0.1 }] as NcMachineOptions[]) {
      const p = read(TEXT, half);
      expect([p.pace, p.stats.time, Array.from(p.moves.time)]).toEqual([undefined, plain.stats.time, Array.from(plain.moves.time)]);
    }
  });

  it('회전축과 함께 도는 이동에는 넣지 않고 그 수를 센다', () => {
    const text = 'G21 G90 G17\nG0 X0 Y0 Z30\nG1 X50 A90 F500\nX0 A0\nG1 A180\nX20\nX40';
    for (const rotary of [false, true]) {
      const p = read(text, M(1000, 0.05), { rotary });
      const turning = Array.from(p.moves.line, (l, i) => (l >= 2 && l <= 4 ? i : -1)).filter((i) => i >= 0);
      expect([p.pace!.left, turning.every((i) => p.pace!.extra[i] === 0), agree(p)]).toEqual([turning.length, true, true]);
    }
  });

  it('차례로 이은 프로그램: 사이에서 멈추고, 안전 높이를 맞춰 길어진 급속까지 다시 셈한다', () => {
    const one = (n: number, high: number): string => `%\nO${n}\nG21 G90 G17 G54\nT${n} M6\nG0 X0 Y0 Z5\nG1 Z-1 F800\nX50\nY50\nG0 Z${high}\nG91 G28 Z0\nG90\nM30\n%`;
    const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
    const joined = read(chainNcFiles([[{ name: 'a.nc', bytes: bytes(one(1, 5)) }], [{ name: 'b.nc', bytes: bytes(one(2, 80)) }]]), M(1000, 0.05));
    // 첫 프로그램의 G28도 80 + 25까지 올라간다: 한 글로 이어 적은 것과 같다(그 사이의 M0에서 멈춤)
    const whole = read(`${HEAD}T1 M6\nG0 X0 Y0 Z5\nG1 Z-1 F800\nX50\nY50\nG0 Z5\nG0 Z105\nM0\nT2 M6\nG0 X0 Y0 Z5\nG1 Z-1 F800\nX50\nY50\nG0 Z80\nG0 Z105`, M(1000, 0.05), { initialPosition: [0, 0, 5], dialect: 'fanuc' });
    expect([agree(joined), joined.pace!.extra.length, joined.pace!.marks]).toEqual([true, joined.moves.count, undefined]);
    const from = (p: NcProgram): number => ncTimeline(p).at(-1)! - ncTimeline(p)[p.moves.line.findIndex((_, i) => p.moves.points[i * 3 + 5] === -1)]!;
    expect(Math.abs(from(joined) - from(whole))).toBeLessThan(1e-3);
  });

  it('깎는 양의 이송은 적힌 그대로다: 역시간으로 나눈 원호도 가속 때문에 느려진 것으로 세지 않는다', () => {
    const text = `${HEAD}G68.2 X0 Y0 Z0 I0 J30 K0\nG53.1\nG0 X0 Y0 Z0\nG93 G2 X0 Y0 I10 J0 F60\nG94 G1 X9 F600`;
    const speeds = (m?: NcMachineOptions): number[] => {
      const p = read(text, m, { dialect: 'fanuc' });
      return Array.from(cutSpeeds(p.moves, p.arcs, ncTimeline(p), p.pace?.extra));
    };
    const [plain, paced] = [speeds(), speeds(M(300, 0.05))];
    expect(plain.filter((v, i) => Math.abs(v - paced[i]!) > 1e-3 * Math.max(1, v))).toEqual([]);
    expect(plain.some((v) => v > 3700)).toBe(true);
  });
});
