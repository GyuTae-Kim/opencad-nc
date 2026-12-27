/** 641차: 남은 살 깎기의 셈(src/rest.ts). 물음 하나를 셈하고 끝난다 — 그만두기는 부르는 쪽이 워커를 끝내는 것이다 */
/// <reference lib="webworker" />
import { checkRest, makeRest, type RestAsk, type RestFault, type RestMade } from '../rest';
import type { SimMoves } from '../sim/engine';

export type RestJob = { type: 'make'; ask: RestAsk } | { type: 'check'; ask: RestAsk; made: Pick<RestMade, 'places' | 'guards'>; path: SimMoves; near: number };
export type RestReply = { type: 'progress'; done: number } | { type: 'made'; made: RestMade } | { type: 'checked'; fault: { fault: RestFault; move: number } | null };

const ctx = self as unknown as DedicatedWorkerGlobalScope;
const say = (m: RestReply): void => ctx.postMessage(m);
function run<T>(g: Generator<number, T>): T {
  let [last, most] = [0, 0];
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
    most = Math.max(most, r.value);
    if (performance.now() - last > 100) {
      last = performance.now();
      say({ type: 'progress', done: most });
    }
  }
}
ctx.onmessage = ({ data: m }: MessageEvent<RestJob>) => say(m.type === 'make' ? { type: 'made', made: run(makeRest(m.ask)) } : { type: 'checked', fault: run(checkRest(m.ask, m.made, m.path, m.near)) });
ctx.onmessageerror = () => {
  throw new Error('워커가 멈췄습니다(메모리가 모자랄 수 있습니다)');
};
