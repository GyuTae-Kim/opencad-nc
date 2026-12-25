/**
 * 깎은 모양을 견주는 워커의 대역이 쓰는 셈. shapeJob과 같되, 한 시험 파일 안에서 목표 모양과 입력이 모두 같으면 앞에서 셈한 답을 다시 준다.
 * 부피를 재는 점은 칸 수와 상관없이 10만 개쯤이라 격자를 줄여도 한 번에 수십 ms가 걸린다. 화면 시험은 같은 부품을 여러 번 연다.
 */
import { createHash } from 'node:crypto';
import { serialize } from 'node:v8';
import type { ShapeInput } from '../../src/sim/shape';
import { shapeJob, type ShapeReply, type StlAsk } from '../../src/sim/shape-protocol';

const known = new Map<string, ShapeReply[]>();
const hash = (b: Uint8Array): string => createHash('sha1').update(b).digest('hex');

export function shapeAnswers(send: (m: ShapeReply) => void): (ask: ShapeInput | StlAsk | null) => Promise<void> {
  /** 읽은 목표 모양(바이트와 부품 번호) */
  let part = '';
  let keep: ShapeReply[] | null = null;
  const job = shapeJob((m) => {
    // 받은 쪽이 고쳐도 적어 둔 답은 그대로다
    keep?.push(structuredClone(m));
    send(m);
  });
  return async (ask) => {
    if (!ask) return job(ask);
    if ('stl' in ask) {
      const file = ask.stl;
      // 604차: 워커가 앞서 읽은 파일을 쓴다
      if (!file) return job(ask);
      const arrayBuffer = async (): Promise<ArrayBuffer> => {
        const b = await file.arrayBuffer();
        part = `${hash(new Uint8Array(b))} ${ask.part ?? -1}`;
        return b;
      };
      return job({ ...ask, stl: { arrayBuffer } as Blob });
    }
    const key = `${part} ${hash(serialize(ask))}`;
    const old = known.get(key);
    if (old) {
      for (const m of old) send(structuredClone(m));
      return;
    }
    known.set(key, (keep = []));
    // 견주기는 첫 기다림 없이 그 자리에서 끝난다
    const done = job(ask);
    keep = null;
    return done;
  };
}
