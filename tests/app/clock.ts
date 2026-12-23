/**
 * 591차: 코어와 앱이 setTimeout으로 재는 시간(머무르기 0.5초, 측정 도구를 기다리는 3초)을 진짜로 기다리지 않고 가짜 시계로 넘긴다.
 * 바꾸는 것은 setTimeout·clearTimeout뿐이다 — 그림 틀·Date·performance는 진짜 그대로. 기다리는 동안 건 시계만 가짜이니 그 일은 run 안에서 시작한다.
 */
import { vi } from 'vitest';

/** 코어의 머무르기 시간(inference.track.dwellMs의 기본 — measure-track-core.test.ts가 값을 본다) */
export const DWELL_MS = 500;

/** run에서 건 시계를 ms만큼 넘긴다. before는 마지막 1 ms 바로 앞에서 부른다(아직 울리지 않았는지 보는 자리) */
export function skip(run: () => void, ms: number, before?: () => void): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    run();
    vi.advanceTimersByTime(ms - 1);
    before?.();
    vi.advanceTimersByTime(1);
  } finally {
    vi.useRealTimers();
  }
}

/** 약속이 끝날 때까지, 걸린 시계가 있을 때만 step씩 넘긴다. 사이마다 진짜 이벤트 루프를 한 바퀴 돌려 메시지·조각 받기가 그대로 지나간다. 넘긴 시간(ms)을 함께 준다 */
export async function skipUntil<T>(run: () => Promise<T>, limit: number, step = 100): Promise<{ value: T; ms: number }> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    let done: { value: T } | null = null;
    let failed: { error: unknown } | null = null;
    run().then(
      (value) => (done = { value }),
      (error: unknown) => (failed = { error }),
    );
    const end = Date.now() + 10_000;
    for (let ms = 0; ms <= limit && Date.now() < end; ) {
      await new Promise<void>((r) => setImmediate(r));
      if (failed) throw (failed as { error: unknown }).error;
      if (done) return { value: (done as { value: T }).value, ms };
      if (!vi.getTimerCount()) continue;
      vi.advanceTimersByTime(step);
      ms += step;
    }
    throw new Error(`시계를 ${limit} ms 넘겨도 끝나지 않음(진짜 시간으로는 10초)`);
  } finally {
    vi.useRealTimers();
  }
}
