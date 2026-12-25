/**
 * 610차: 반올림과 진짜 꺾임이 비슷한 크기인 잘게 나눈 곡선(src/pace.ts bends). 답은 손셈이다: 반지름 R을 도는 속도는 √(aR), 귀에서 멈추는 곧은 선은 저마다 서서 출발해 서는 시간.
 * 꺾인 각이 반올림의 한두 배면 한 자리만 보고 잰 반지름이 절반까지 작아져, 매끈한 곡선이 4 ~ 20% 오래 걸린다고 나왔다
 */
import { describe, expect, it } from 'vitest';
import { parseNcFile } from '../src/index';

const A = 500;
const V = 100;
type P = [number, number];
const time = (from: P, pts: P[], digits: number, cornerMm: number): number => {
  const r = parseNcFile('a.nc', `G21 G17 G90 G94\nG1 F${V * 60} ${pts.map(([x, y]) => `X${x.toFixed(digits)} Y${y.toFixed(digits)}`).join('\n')}`, { gcode: { dialect: 'fanuc', initialPosition: [...from, 0], machine: { accelMm: [A, A, A], cornerMm } } });
  if (!('program' in r)) throw new Error('프로그램이 아님');
  return r.program.stats.time;
};
/** 서서 출발해 거리 d를 v까지 내며 가고 서는 시간 */
const alone = (d: number, v: number, a = A): number => (d >= (v * v) / a ? d / v + v / a : 2 * Math.sqrt(d / a));
/** 꺾은선을 step쯤으로 나눈 점(첫 점 빼고) */
const cut = (c: P[], step: number): P[] =>
  c.slice(1).flatMap((b, i) => {
    const a = c[i]!;
    const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step);
    return Array.from({ length: n }, (_, k): P => [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n]);
  });

describe('반올림의 몇 배까지만 꺾인 자리', () => {
  it('잘게 나눈 원은 그 원의 속도로 돈다: 한 조각이 도는 각이 반올림의 0.5 ~ 6배', () => {
    const off: string[] = [];
    for (const [R, step, digits] of [[6, 0.03, 4], [2, 0.03, 4], [1, 0.03, 4], [10, 0.1, 3], [4, 0.1, 3], [1.5, 0.1, 3], [20, 0.3, 3]] as const)
      for (const width of [0.005, 0.05]) {
        const n = Math.round((2 * Math.PI * R) / step);
        const got = time([R, 0], Array.from({ length: n }, (_, k): P => [R * Math.cos((2 * Math.PI * (k + 1)) / n), R * Math.sin((2 * Math.PI * (k + 1)) / n)]), digits, width);
        const want = alone(2 * Math.PI * R, Math.min(V, Math.sqrt(A * R)));
        if (Math.abs(got / want - 1) > 0.03) off.push(`R${R} ${step}/${digits} 폭 ${width}: ${(100 * (got / want - 1)).toFixed(1)}%`);
      }
    expect(off).toEqual([]);
  });

  it('진짜 귀는 그대로다: 곧은 선 사이가 반올림의 2 ~ 11배만 꺾여도 폭 0이면 멈추고, 폭을 주면 짧은 조각의 반과 폭으로 돈다', () => {
    const off: string[] = [];
    for (const [step, digits] of [[0.03, 4], [0.1, 3]] as const) {
      // 두 이동의 방향이 끝점의 반올림만으로 틀어질 수 있는 각(축마다 반 자리, 대각선 쪽)
      const mist = (4 * Math.SQRT2 * 0.5 * 10 ** -digits) / step;
      for (const times of [2.2, 4, 7, 11]) {
        const th = times * mist;
        const c: P[] = [[0, 0], [6, 0], [6 + 6 * Math.cos(th), 6 * Math.sin(th)]];
        const stop = time([0, 0], cut(c, step), digits, 0);
        // 짧은 조각의 반에서 접하는 원호: v² = a · (조각의 반 ÷ tan(각의 반))
        const v2 = (A * (step / 2)) / Math.tan(th / 2);
        const through = (2 * (2 * Math.sqrt(A * 6 + v2 / 2) - Math.sqrt(v2))) / A;
        const round = time([0, 0], cut(c, step), digits, 0.05);
        // 둘째 선은 기울어 두 축의 가속이 함께 든다: 1 / cos까지 빠르다. 꺾인 각은 반올림만큼 흔들린다
        if (Math.abs(stop / (2 * alone(6, V)) - 1) > 0.03 || Math.abs(round / through - 1) > 0.06) off.push(`${step}/${digits} ${times}배: ${stop.toFixed(4)} ${round.toFixed(4)} / ${through.toFixed(4)}`);
      }
    }
    expect(off).toEqual([]);
  });

  it('귀 곁의 곧은 선은 느려지지 않는다: 아주 잘게 나누면 직각도 반올림의 다섯 배쯤이라 함께 넓게 보지만, 창은 귀를 넘지 않는다', () => {
    // 한 변 5인 네모를 0.01 mm씩 셋째 자리까지. 귀마다 멈추므로 네 변을 저마다 서서 출발해 선다
    const got = time([0, 0], cut([[0, 0], [5, 0], [5, 5], [0, 5], [0, 0]], 0.01), 3, 0);
    expect(Math.abs(got / (4 * alone(5, V)) - 1)).toBeLessThan(0.005);
  });

  it('곧은 선에서 원호로 들어가면 원호가 시작하는 데부터 그 원호의 속도다: 직선을 한 번에 적든 나누든, 조각이 고르든 들쭉날쭉하든(611차)', () => {
    /** 거리 d를 속도 u로 들어가 w로 나가는 시간(u · w에서 줄이고 늘릴 거리는 넉넉하다) */
    const between = (d: number, u: number, w: number): number => {
      const peak = Math.min(V, Math.sqrt((2 * A * d + u * u + w * w) / 2));
      return (2 * peak - u - w) / A + (d - (2 * peak * peak - u * u - w * w) / (2 * A)) / peak;
    };
    const off: string[] = [];
    // 직선 5 → 왼쪽으로 90도 → 직선 4 → 오른쪽으로 90도 → 직선 6. 원호의 끝까지 반지름이 R인 속도를 넘지 못한다
    for (const [R, step, digits] of [[0.5, 0.02, 3], [0.5, 0.05, 3], [0.5, 0.2, 4], [1, 0.05, 3], [1, 0.1, 4], [3, 0.1, 3]] as const)
      for (const whole of [true, false])
        for (const rough of [0, 0.6]) {
          const n = Math.round((Math.PI * R) / 2 / step);
          // 조각의 끝을 앞뒤로 번갈아 밀어 길이를 들쭉날쭉하게
          const q = Array.from({ length: n }, (_, k) => ((k + 1 + (k + 1 < n && k % 2 ? rough / 2 : 0)) / n) * (Math.PI / 2));
          const line = (a: P, b: P): P[] => (whole ? [b] : cut([a, b], step));
          const pts: P[] = [
            ...line([0, 0], [5, 0]),
            ...q.map((t): P => [5 + R * Math.sin(t), R - R * Math.cos(t)]),
            ...line([5 + R, R], [5 + R, R + 4]),
            ...q.map((t): P => [5 + 2 * R - R * Math.cos(t), R + 4 + R * Math.sin(t)]),
            ...line([5 + 2 * R, 2 * R + 4], [11 + 2 * R, 2 * R + 4]),
          ];
          const v = Math.sqrt(A * R);
          const want = between(5, 0, v) + between(4, v, v) + between(6, v, 0) + (Math.PI * R) / v;
          const got = time([0, 0], pts, digits, 0.05);
          if (Math.abs(got / want - 1) > 0.04) off.push(`R${R} ${step}/${digits} ${whole ? '한 번에' : '나눔'} ${rough}: ${(100 * (got / want - 1)).toFixed(1)}%`);
        }
    expect(off).toEqual([]);
  });
});
