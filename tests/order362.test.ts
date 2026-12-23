/**
 * 362차 (B) CI: 시험 조각 안 차례(SKP 372차 꼴). 결과 캐시가 없는 CI에서 vitest 기본 차례(BaseSequencer.sort)는 파일 바이트 큰 것부터라,
 * 바이트가 작고 오래 도는 파일 — 계산이 무거운 sl-ring-close(CI 12.0~12.6초)·본문을 도우미(i18n-screens199-tour.ts)에 둔 i18n-screens199-ko-en-ja(4.7~6.3초) —
 * 이 조각 맨 끝에 혼자 돌았다: 끝난 PR 실행 셋(359~361차 — #404~#406)의 가장 늦은 시험 조각 넷 모두에서 앞 파일이 끝난 뒤 그 파일 하나만 3.3~4.8초.
 * tests/weighted-sequencer.ts가 조각을 쓰는 실행에서 조각 안 차례도 나눔과 같은 무게 큰 것부터로 돌린다(그 넷의 파일 시간으로 일꾼 셋 목록 배정을 흉내 낸
 * vitest 창 −1.1~−3.7초, 평균 −2.0초 — 셈 .runtime/r362/tail-sim.mjs). 나눔(어느 파일이 어느 조각)은 그대로.
 * 지키는 것: ① 조각 다섯의 합이 시험 파일 전체이고 겹침 0(나눔 그대로) ② 조각마다 차례가 무게 큰 것부터(같으면 경로 사전 차례) — 표의 가장 무거운 다섯은 저마다 조각 맨 앞,
 * 꼬리였던 하나는 그 조각의 앞 셋 안(다른 하나 sl-ring-close는 586차에 시험을 줄여 무겁지 않다 — 무게 차례로만) ③ 조각을 쓰지 않는 실행(npm test·로컬 vitest)은 vitest 기본 차례(부모 sort) 그대로.
 * vitest/node는 부모 순서기만 가짜로 바꾼다(node 쪽 꾸러미를 시험 일꾼에 읽지 않게 — 가짜 부모 sort는 받은 차례를 뒤집어 돌려줘 불렸는지 가린다).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { WeightedSequencer } from './weighted-sequencer';

vi.mock('vitest/node', () => ({
  BaseSequencer: class {
    ctx: unknown;
    constructor(ctx: unknown) {
      this.ctx = ctx;
    }
    async sort(files: unknown[]): Promise<unknown[]> {
      return [...files].reverse();
    }
  },
}));

const ROOT = resolve(__dirname, '..');
const weights = JSON.parse(readFileSync(join(ROOT, 'tests/shard-weights.json'), 'utf8')) as Record<string, number>;
/** vite.config test.include(tests/**\/*.test.ts)와 같은 시험 파일 */
const FILES = (readdirSync(join(ROOT, 'tests'), { recursive: true }) as string[])
  .map((f) => `tests/${f.split(sep).join('/')}`)
  .filter((f) => f.endsWith('.test.ts'))
  .sort();
/** 359~361차 가장 늦은 조각 맨 끝에 혼자 돌던 파일 */
const TAILS = ['tests/app/i18n-screens199-ko-en-ja.test.ts'];
type Spec = Parameters<WeightedSequencer['sort']>[0][number];
const spec = (k: string): Spec => ({ moduleId: join(ROOT, k) }) as unknown as Spec;
const key = (s: Spec): string => s.moduleId.slice(ROOT.length + 1).split(sep).join('/');
const make = (shard?: { index: number; count: number }): WeightedSequencer => new WeightedSequencer({ config: { root: ROOT, shard } } as never);
const known = Object.values(weights).sort((a, b) => a - b);
const fallback = known[Math.floor(known.length / 2)]!;
const w = (k: string): number => weights[k] ?? fallback;
const heavyFirst = (a: string, b: string): number => w(b) - w(a) || (a < b ? -1 : a > b ? 1 : 0);

describe('362차 시험 조각 안 차례', () => {
  it('① 조각 다섯의 합이 시험 파일 전체이고 겹침 0 · ② 조각마다 무게 큰 것부터(꼬리였던 것은 앞 셋 안)', async () => {
    const all: string[] = [];
    const firsts: string[] = [];
    const bad: string[] = [];
    for (let index = 1; index <= 5; index++) {
      const seq = make({ index, count: 5 });
      const order = (await seq.sort(await seq.shard(FILES.map(spec)))).map(key);
      all.push(...order);
      firsts.push(order[0]!);
      if (order.join('\n') !== [...order].sort(heavyFirst).join('\n')) bad.push(`조각 ${index}: 무게 큰 것부터가 아님(맨 앞 ${order[0]}, 맨 끝 ${order.at(-1)})`);
      for (const f of TAILS) if (order.includes(f) && order.indexOf(f) >= 3) bad.push(`조각 ${index}: ${f} 자리 ${order.indexOf(f)}(${order.length}개 가운데 — 앞 셋 안이어야)`);
    }
    expect(bad, bad.join('\n')).toEqual([]);
    expect([...all].sort(), '조각 합').toEqual(FILES);
    expect([...firsts].sort(), '조각마다 맨 앞 = 표의 가장 무거운 다섯').toEqual([...FILES].sort(heavyFirst).slice(0, 5).sort());
  });

  it('③ 조각을 쓰지 않는 실행은 vitest 기본 차례(부모 sort) 그대로', async () => {
    const input = FILES.slice(0, 7).map(spec);
    expect((await make().sort(input)).map(key)).toEqual(FILES.slice(0, 7).reverse());
    expect(await make().shard(input)).toBe(input);
  });
});
