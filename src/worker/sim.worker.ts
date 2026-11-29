/**
 * 깎기 시뮬레이션 워커: 높이 지도를 화면 밖에서 계산하고 바뀐 조각 그물만 돌려준다(몸통은 src/sim/runner.ts, 메시지는 src/sim/protocol.ts).
 */
/// <reference lib="webworker" />
import type { SimRequest } from '../sim/protocol';
import { SimRunner } from '../sim/runner';

const ctx = self as unknown as DedicatedWorkerGlobalScope;
const runner = new SimRunner((msg, transfer) => ctx.postMessage(msg, transfer));
ctx.onmessage = (ev: MessageEvent<SimRequest>) => runner.handle(ev.data);
// 240차: 요청을 풀지 못하면(messageerror — 처음 요청은 이동 배열을 복사해 받아 메모리가 모자랄 수 있다, gen도 없다) 응답 없이 끝나 메인의 계산 중 표시가 남았다 —
// 던져 메인 onerror(sim.ts — fail: 오류 글·워커를 끝냄)로(같은 원문). handle 안에서 던진 것도 같은 길이다
ctx.onmessageerror = () => {
  throw new Error('워커가 멈췄습니다(메모리가 모자랄 수 있습니다)');
};
