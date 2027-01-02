/** 661차: 3D 모형에서 짓는 워커(셈은 src/craft-solid-job.ts). 상자가 열려 있는 동안 남아 모형을 들고 있는다. 셈하는 사이에 온 새 요청을 받으려고 틈틈이 쉰다 */
/// <reference lib="webworker" />
import { solidJob, type SolidRequest } from '../craft-solid-job';

const ctx = self as unknown as DedicatedWorkerGlobalScope;
/** 쌓인 메시지를 먼저 받게 한 바퀴 쉰다(setTimeout은 되풀이하면 4 ms씩 늦춘다) */
const { port1, port2 } = new MessageChannel();
const turn = (): Promise<void> =>
  new Promise((r) => {
    port1.onmessage = () => r();
    port2.postMessage(0);
  });
const job = solidJob((m) => ctx.postMessage(m), turn);
ctx.onmessage = (ev: MessageEvent<SolidRequest | null>) => void job(ev.data);
// 요청을 풀지 못하면(받을 메모리가 모자람) 던져 부르는 쪽의 onerror로
ctx.onmessageerror = () => {
  throw new Error('워커가 멈췄습니다(메모리가 모자랄 수 있습니다)');
};
