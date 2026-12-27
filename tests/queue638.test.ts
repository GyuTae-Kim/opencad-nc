/**
 * 638차: 기계에 걸 차례(src/queue.ts). 답은 모두 손으로 적었다: 「꽂는 수 · 늦는 수 | 기계마다의 차례」.
 * 무작위 작업에서 모든 차례와 모든 빼는 법을 대어 본 답과 견준 것은 README 638차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { clockOf, planQueue, workDays, type QueueAsk, type QueueItem, type QueuePlan } from '../src/queue';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
/** 2024-10-04(금)의 날 수 */
const FRI = 20000;
interface Job {
  /** 「3A 5B」: 번호와 공구. 번호가 없으면 번호를 보지 않는다 */
  t: string;
  h: number;
  due?: number;
  on?: number[];
}
interface Machine {
  slots?: number;
  fixed?: string;
  h?: number;
  from?: number;
}
function plan(jobs: Job[], machines: Machine[] = [{}], more: Partial<QueueAsk> = {}, most?: [number, number]): { says: string; plan: QueuePlan; names(l: readonly number[]): string } {
  const items: QueueItem[] = [];
  const of = (s = ''): number[] =>
    s.split(' ').filter(Boolean).map((x) => {
      const [, no, id] = /^(\d*)(.+)$/.exec(x)!;
      const number = no ? Number(no) : null;
      const at = items.findIndex((y) => y.id === id && y.number === number);
      return at >= 0 ? at : items.push({ id: id!, number }) - 1;
    });
  const p = run(planQueue({
    items,
    jobs: jobs.map((j) => ({ needs: of(j.t), sec: j.h * 3600, due: j.due === undefined ? null : FRI + j.due, on: j.on ?? machines.map((_, i) => i) })),
    machines: machines.map((m) => ({ fixed: of(m.fixed), slots: m.slots ?? Infinity, day: (m.h ?? 8) * 3600, from: FRI + (m.from ?? 0) })),
    swap: 60,
    off: 0,
    goal: 'few',
    ...more,
  }, most));
  return { says: `${p.puts} · ${p.late} | ${p.rows.map((l) => l.map((r) => r.job + 1).join('')).join('/')}`, plan: p, names: (l) => l.map((i) => `${items[i]!.number ?? ''}${items[i]!.id}`).join(' ') };
}

describe('꽂고 빼는 것', () => {
  it('번호가 같아도 다른 공구면 갈아 끼우고, 번호가 다르면 같은 공구라도 옮겨 꽂는다. 번호를 맞춰 쓰면 그대로다', () => {
    expect(plan([{ t: '5A', h: 1 }, { t: '5B', h: 1 }, { t: '5A', h: 1 }]).says).toBe('2 · 0 | 132');
    const moved = plan([{ t: '3A', h: 1 }, { t: '7A', h: 1 }]);
    expect([moved.says, moved.plan.rows[0]![1]!.moved.map((x) => moved.names(x))]).toEqual(['2 · 0 | 12', ['3A 7A']]);
    expect(plan([{ t: 'A', h: 1 }, { t: 'A', h: 1 }]).says).toBe('1 · 0 | 12');
  });
  it('자리가 모자라면 가장 늦게 다시 쓸 것을 빼고, 남으면 빼지 않는다. 자리가 남아도 번호가 부딪치면 뺀다', () => {
    const tight = plan([{ t: '1A 2B', h: 8, due: 0 }, { t: '3C 4D', h: 7.9, due: 1 }, { t: '1A 5E', h: 7.9, due: 2 }, { t: '2B 5E', h: 7.9, due: 3 }], [{ slots: 3 }], { swap: 1 });
    expect([tight.says, tight.names(tight.plan.rows[0]![1]!.out)]).toEqual(['6 · 1 | 1234', '2B']);
    expect([plan([{ t: '1A', h: 1 }, { t: '1B', h: 1 }], [{ slots: 20 }]), plan([{ t: '1A', h: 1 }, { t: '2B', h: 1 }], [{ slots: 20 }])].map((x) => x.plan.rows[0]![1]!.out.length)).toEqual([1, 0]);
  });
  it('걸 수 없는 것은 까닭을 말하고 나머지로 짠다: 모자란 자리, 늘 꽂아 두는 공구와 부딪침, 두 번호로 부르는 공구', () => {
    const big = plan([{ t: '1A 2B 3C', h: 1 }, { t: '1A', h: 1 }], [{ slots: 2 }]);
    expect([big.plan.left, big.says]).toEqual([[{ job: 0, why: [{ machine: 0, why: { short: 1 } }] }], '1 · 0 | 2']);
    const why = (t: string, m: Machine): unknown => plan([{ t, h: 1 }], [m]).plan.left[0]?.why[0]!.why;
    expect([why('1A 2B', { slots: 2, fixed: '9P' }), why('9B', { slots: 5, fixed: '9P' }), why('1A 5A', { slots: 1 })]).toEqual([{ short: 1 }, { fixed: 1 }, { short: 1 }]);
    expect(plan([{ t: '9P 1A', h: 1 }], [{ slots: 5, fixed: '9P' }]).says).toBe('1 · 0 | 1');
  });
});

describe('차례', () => {
  it('공구가 겹치는 것끼리 모으되 약속한 날이 먼저다', () => {
    const two = (...due: (number | undefined)[]): Job[] => due.map((x, i) => ({ t: i % 2 ? '1C 2D' : '1A 2B', h: 7, due: x }));
    expect(plan(two(undefined, undefined, undefined, undefined), [{ slots: 2 }]).says).toMatch(/^4 · 0/);
    expect([plan(two(undefined, 0, undefined, undefined), [{ slots: 2 }]).says, plan(two(0, 1, 2, 3), [{ slots: 2 }]).says]).toEqual(['4 · 0 | 2413', '8 · 0 | 1234']);
  });
  it('모두 지킬 수 없으면 늦는 수를 줄이고, 날이 없는 작업은 뒤로 민다', () => {
    expect([plan([{ t: '1A', h: 24, due: 0 }, { t: '1A', h: 8, due: 0 }], [{}], { swap: 0 }).says, plan([{ t: '1A', h: 8 }, { t: '1A', h: 8, due: 0 }], [{}], { swap: 0 }).says]).toEqual(['1 · 1 | 21', '1 · 0 | 21']);
  });
  it('기계 둘: 걸 수 있는 기계와 자리 수를 지키고, 빨리 끝내기를 고르면 나누고, 한 벌로 모자라는 공구를 말한다', () => {
    expect([plan([{ t: '1A', h: 1, on: [1] }, { t: '1A', h: 1, on: [0] }], [{}, {}]).says, plan([{ t: '1A 2B 3C', h: 1 }], [{ slots: 2 }, { slots: 3 }]).says]).toEqual(['2 · 0 | 2/1', '3 · 0 | /1']);
    const same: Job[] = [{ t: '1A', h: 8 }, { t: '1A', h: 8 }];
    expect([plan(same, [{}, {}]).plan.puts, plan(same, [{}, {}], { goal: 'soon' }).plan.puts]).toEqual([1, 2]);
    const apart: Job[] = [{ t: '1A', h: 8, on: [0] }, { t: '1A', h: 8, on: [1] }];
    expect([plan(apart, [{}, {}], { swap: 0 }).plan.twice, plan(apart, [{}, { from: 1 }], { swap: 0 }).plan.twice]).toEqual([[0], []]);
  });
  it('차례가 너무 많으면 다 보지 않았다고 하고, 그래도 넣은 차례보다 못하지 않다', () => {
    const jobs = Array.from({ length: 14 }, (_, i): Job => ({ t: [0, 1, 2, 3].map((k) => `${k + 1}${String.fromCharCode(65 + ((i * 5 + k * 3) % 11))}`).join(' '), h: 3, due: i % 3 ? undefined : i }));
    const { plan: p } = plan(jobs, [{ slots: 5 }], {}, [500, 1000]);
    expect([p.exact, p.tried > 1000, p.late < p.given.late || p.puts <= p.given.puts, p.rows[0]!.length]).toEqual([false, true, true, 14]);
  });
});

it('날짜: 하루에 도는 시간과 쉬는 날로 옮기고, 하루의 끝에 꼭 맞으면 그날이다', () => {
  const m = { from: FRI, day: 8 * 3600 };
  // 금요일에 시작해 20시간이면 셋째 도는 날이다: 쉬는 날이 없으면 일, 일요일만 쉬면 월, 토 · 일을 쉬면 화
  expect([0, 1, 2].map((off) => clockOf(m, 20 * 3600, off, true).day - FRI)).toEqual([2, 3, 4]);
  expect([0, 1, 2].map((off) => workDays(FRI, FRI + 9, off))).toEqual([10, 8, 6]);
  expect([clockOf(m, 16 * 3600, 0, true), clockOf(m, 16 * 3600, 0, false)]).toEqual([{ day: FRI + 1, sec: 8 * 3600 }, { day: FRI + 2, sec: 0 }]);
  expect([plan([{ t: '1A', h: 8, due: 0 }], [{}], { swap: 0 }), plan([{ t: '1A', h: 20, due: 1 }]), plan([{ t: '1A', h: 8, due: 1 }], [{ from: 2 }])].map((x) => x.plan.rows[0]![0]!.late)).toEqual([0, 1, 2]);
});
