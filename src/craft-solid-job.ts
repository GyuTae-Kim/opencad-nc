/**
 * 661차: 3D 모형에서 짓는 워커(src/worker/solid.worker.ts)의 일과 주고받는 것. 모형을 한 번 읽어 두고, 놓는 법과 값이 바뀔 때마다 길을 다시 셈하고(craft-solid.ts) 지은 글을 견준다(craft-solid-check.ts).
 *
 * 요청마다 번호가 있고, 끝을 알리는 답(progress가 아닌 것)은 가장 늦은 요청의 것만 간다. 새 요청이 오거나 그만두라고 하면(null) 하던 셈은 쉬는 틈에 그친다. 세모는 워커에만 둔다.
 */
import { Reach, type Tip } from './craft-reach';
import { makeSolid, type SolidAsk, type SolidFault, type SolidMade } from './craft-solid';
import { seeSolid, type SolidSeeAsk, type SolidSeen } from './craft-solid-check';
import { placeTriangles, solidFacts, type SolidFacts } from './craft-solid-mesh';
import { kept, lookStl, nodeHeights, type Stl, type StlLook } from './sim/target';
import { onlyPart, readTarget } from './sim/target-read';

export type SolidRequest = { no: number } & (
  | { what: 'read'; file: Blob | ArrayBuffer }
  /** turn = 돌린 행 셋, part = 부품 하나만(없으면 모두) */
  | { what: 'look'; turn: number[]; part: number | null }
  /** m = 모형의 수 → 작업 좌표(3 × 3과 옮김) */
  | { what: 'rough'; m: number[]; part: number | null; ask: Omit<SolidAsk, 'tri'> }
  | { what: 'see'; m: number[]; part: number | null; ask: SolidSeeAsk }
);
export type SolidReply = { no: number } & (
  | { what: 'progress'; done: number }
  | { what: 'read'; count: number; parts: string[]; unit: StlLook['own'] | NonNullable<StlLook['file']>['unit'] }
  | { what: 'look'; look: StlLook; facts: SolidFacts }
  | { what: 'rough'; made: SolidMade | { fault: SolidFault } }
  | { what: 'see'; seen: SolidSeen }
  | { what: 'failed'; why: string }
);

/** turn = 쌓인 요청을 받을 틈을 준다(워커). 없으면 그 자리에서 끝까지 한다 */
export function solidJob(send: (m: SolidReply) => void, turn?: () => Promise<void>): (q: SolidRequest | null) => Promise<void> {
  let stl: Stl | null = null;
  let now = 0;
  /** 마지막으로 놓은 세모들(같은 자리면 다시 놓지 않는다) */
  let placed: { key: string; tri: Float64Array } | null = null;
  const place = (m: readonly number[], part: number | null): Float64Array => {
    const key = `${part} ${m.join()}`;
    if (placed?.key !== key) placed = { key, tri: placeTriangles(part === null ? stl! : onlyPart(stl!, part), m) };
    return placed.tri;
  };
  return async (q) => {
    const own = ++now;
    if (!q) return;
    /** 끝까지. 그 사이에 새 요청이 왔으면 null */
    const run = async <T>(g: Generator<number, T>, from = 0, to = 1): Promise<{ got: T } | null> => {
      for (;;) {
        const r = g.next();
        if (r.done) return { got: r.value };
        send({ no: q.no, what: 'progress', done: from + (to - from) * r.value });
        if (turn) await turn();
        if (own !== now) return null;
      }
    };
    try {
      if (q.what === 'read') {
        const got = await readTarget(q.file instanceof ArrayBuffer ? q.file : await q.file.arrayBuffer());
        if (own !== now) return;
        [stl, placed] = [got, null];
        return send({ no: q.no, what: 'read', count: got.count, parts: got.file?.parts.map((p) => p.name) ?? [], unit: got.file?.unit ?? got.own });
      }
      if (!stl) throw new Error('모형을 읽지 않았습니다');
      if (q.what === 'look') {
        const only = q.part === null ? stl : onlyPart(stl, q.part);
        const look = lookStl(only, q.turn, 1);
        return send({ no: q.no, what: 'look', look, facts: solidFacts(placeTriangles(only, [...q.turn, 0, 0, 0]), look.min[2]!, 1) });
      }
      const tri = place(q.m, q.part);
      if (q.what === 'rough') {
        const r = await run(makeSolid({ ...q.ask, tri }));
        if (r) send({ no: q.no, what: 'rough', made: r.got });
        return;
      }
      const { spec, tips } = q.ask;
      const top = new Float32Array(spec.nx * spec.ny);
      const goal = kept({ stl: q.part === null ? stl : onlyPart(stl, q.part), m: Float64Array.from(q.m) });
      if (!(await run(nodeHeights(goal, spec, 0, 0, top), 0, 0.1))) return;
      const least = tips.reduce((r: number, t: Tip) => Math.min(r, t.r), Infinity);
      const r = await run(seeSolid(new Reach(tri, least / 2), top, q.ask), 0.1, 1);
      if (r) send({ no: q.no, what: 'see', seen: r.got });
    } catch (e) {
      if (own === now) send({ no: q.no, what: 'failed', why: (e as Error).message });
    }
  };
}
