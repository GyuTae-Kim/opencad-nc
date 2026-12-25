/**
 * 590차: 깎은 모양 견주기 워커(셈은 src/sim/shape.ts). 견주기 하나를 셈하고 끝난다 — 그만두기는 부르는 쪽이 워커를 끝내는 것이다.
 * 604차: 목표 모양과 견주는 것이면 답을 준 뒤에도 남아 다음 견주기를 받는다(shape-ui.ts). 셈하는 사이에 온 새 요청을 받으려고 틈틈이 쉰다
 */
/// <reference lib="webworker" />
import type { ShapeInput } from '../sim/shape';
import { shapeJob, type StlAsk } from '../sim/shape-protocol';

const ctx = self as unknown as DedicatedWorkerGlobalScope;
/** 쌓인 메시지를 먼저 받게 한 바퀴 쉰다(setTimeout은 되풀이하면 4 ms씩 늦춘다) */
const { port1, port2 } = new MessageChannel();
const turn = (): Promise<void> =>
  new Promise((r) => {
    port1.onmessage = () => r();
    port2.postMessage(0);
  });
const job = shapeJob((m) => {
  const arrays = (m.type === 'done' || m.type === 'rough') && m.mesh ? [...m.mesh.tiles, ...m.mesh.rest, ...(m.mesh.under ?? []), ...(m.mesh.goal ? [m.mesh.goal] : [])] : [];
  const transfer = arrays.flatMap((a) => Object.values(a).flatMap((v: unknown) => (ArrayBuffer.isView(v) ? [v.buffer as ArrayBuffer] : [])));
  ctx.postMessage(m, transfer);
}, turn);
ctx.onmessage = (ev: MessageEvent<ShapeInput | StlAsk | null>) => {
  void job(ev.data);
};
// 요청을 풀지 못하면(이동 배열을 복사해 받을 메모리가 모자람) 던져 부르는 쪽의 onerror로(sim.worker.ts와 같은 꼴)
ctx.onmessageerror = () => {
  throw new Error('워커가 멈췄습니다(메모리가 모자랄 수 있습니다)');
};
