/**
 * 661차: 3D 모형에서 짓는 워커(src/worker/solid.worker.ts)의 일과 주고받는 것. 모형을 한 번 읽어 두고, 놓는 법과 값이 바뀔 때마다 길을 다시 셈하고(craft-solid.ts) 지은 글을 견준다(craft-solid-check.ts).
 *
 * 662차: 다듬는 길(craft-scan.ts)은 앞의 가공들이 깎은 소재를 알아야 한다: 그 가공들의 길을 받아 여기서 깎아 본다(엔진도 격자도 지은 글을 확인할 때의 것과 같다).
 *
 * 요청마다 번호가 있고, 끝을 알리는 답(progress가 아닌 것)은 가장 늦은 요청의 것만 간다. 새 요청이 오거나 그만두라고 하면(null) 하던 셈은 쉬는 틈에 그친다. 세모는 워커에만 둔다.
 */
import { Reach, type Tip } from './craft-reach';
import { makeSolid, type SolidAsk, type SolidFault, type SolidMade } from './craft-solid';
import { makeScan, type ScanAsk, type ScanFault, type ScanMade } from './craft-scan';
import { seeScan, type ScanPass, type ScanRest } from './craft-scan-check';
import { seeGouge, seeSolid, type SolidBad, type SolidRest, type SolidSeeAsk } from './craft-solid-check';
import { placeTriangles, solidFacts, type SolidFacts } from './craft-solid-mesh';
import { MOVE_FEED, MOVE_RAPID } from './model';
import { SimEngine } from './sim/engine';
import { HeightGrid, gridFor } from './sim/grid';
import { prepareTool } from './sim/tool';
import { kept, lookStl, nodeHeights, type Stl, type StlLook } from './sim/target';
import { onlyPart, readTarget } from './sim/target-read';

export type SolidRequest = { no: number } & (
  | { what: 'read'; file: Blob | ArrayBuffer }
  /** turn = 돌린 행 셋, part = 부품 하나만(없으면 모두) */
  | { what: 'look'; turn: number[]; part: number | null }
  /** m = 모형의 수 → 작업 좌표(3 × 3과 옮김) */
  | { what: 'rough'; m: number[]; part: number | null; ask: Omit<SolidAsk, 'tri'> }
  | { what: 'scan'; m: number[]; part: number | null; ask: Omit<ScanAsk, 'tri' | 'left'>; before: ScanBefore | null }
  /** rough이 null이면 황삭이 없는 글이다. known = 황삭까지 한 글이라 깎아 본 소재를 믿을 수 있다 */
  | { what: 'see'; m: number[]; part: number | null; ask: Omit<SolidSeeAsk, 'rough'> & { rough: SolidSeeAsk['rough'] | null; /** 다듬기들 */ passes?: ScanPass[] } }
);
/** 662차: 다듬기의 앞까지의 소재: 네모난 소재와, 앞의 가공마다의 공구와 길([어떻게, x, y, z]를 이어 적음). more = 황삭의 한 층 */
export interface ScanBefore {
  min: number[];
  max: number[];
  safe: number;
  cuts: { dia: number; nose: number; ball: boolean; steps: Float64Array }[];
  more: number;
}
/** 지은 글을 모형과 견준 것. 다듬기가 있으면 황삭의 계단이 아니라 다듬은 뒤에 남은 것을 준다 */
export type SolidSeen = { ok: true; rest: SolidRest | null; scan: ScanRest | null } | SolidBad;
export type SolidReply = { no: number } & (
  | { what: 'progress'; done: number }
  | { what: 'read'; count: number; parts: string[]; unit: StlLook['own'] | NonNullable<StlLook['file']>['unit'] }
  | { what: 'look'; look: StlLook; facts: SolidFacts }
  | { what: 'rough'; made: SolidMade | { fault: SolidFault } }
  | { what: 'scan'; made: ScanMade | { fault: ScanFault } }
  | { what: 'see'; seen: SolidSeen }
  | { what: 'failed'; why: string }
);

/** 앞의 가공들이 깎은 소재의 높이. 확인할 때와 같은 칸이다(craft-check.ts) */
function* stockAfter(b: ScanBefore): Generator<number, NonNullable<ScanAsk['left']>> {
  const grid = new HeightGrid(gridFor({ min: b.min, max: b.max }, 512));
  const count = b.cuts.reduce((n, c) => n + c.steps.length / 4 + 2, 0);
  const points = new Float64Array(3 * (count + 1));
  const [kind, tool] = [new Uint8Array(count), new Int32Array(count)];
  let n = 0;
  const to = (k: number, t: number, x: number, y: number, z: number): void => {
    [kind[n], tool[n]] = [k, t];
    points.set([x, y, z], 3 * ++n);
  };
  const first = b.cuts[0]?.steps;
  if (first) points.set([first[1]!, first[2]!, b.safe], 0);
  for (const [t, c] of b.cuts.entries()) {
    // 가공 사이는 안전 높이로 건너간다
    to(MOVE_RAPID, t, points[3 * n]!, points[3 * n + 1]!, b.safe);
    to(MOVE_RAPID, t, c.steps[1]!, c.steps[2]!, b.safe);
    for (let k = 0; k < c.steps.length; k += 4) to(c.steps[k] ? MOVE_FEED : MOVE_RAPID, t, c.steps[k + 1]!, c.steps[k + 2]!, c.steps[k + 3]!);
  }
  const engine = new SimEngine(
    { count, kind, points, tool, flags: new Uint16Array(count), arc: new Int32Array(count).fill(-1), arcCenter: new Float64Array(0), arcPlane: new Uint8Array(0), arcSweep: new Float64Array(0), entry: true },
    grid,
    (t) => ((c) => prepareTool({ kind: c.ball ? 'ball' : c.nose ? 'bull' : 'flat', diameter: c.dia, corner: c.nose, angle: 118, tip: 0 }))(b.cuts[t]!),
    { rapidTol: 0.01, maxCheckpoints: 1, checkpointWork: Infinity },
  );
  while (count && !engine.advance({ move: count, frac: 0 }, 40)) yield 0;
  return { spec: grid.spec, h: grid.h, more: b.more };
}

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
      if (q.what === 'scan') {
        const left = q.before && (await run(stockAfter(q.before), 0, 0));
        if (q.before && !left) return;
        const r = await run(makeScan({ ...q.ask, tri, left: left && left.got }));
        if (r) send({ no: q.no, what: 'scan', made: r.got });
        return;
      }
      const { spec, tips, rough, passes = [] } = q.ask;
      const top = new Float32Array(spec.nx * spec.ny);
      const goal = kept({ stl: q.part === null ? stl : onlyPart(stl, q.part), m: Float64Array.from(q.m) });
      if (!(await run(nodeHeights(goal, spec, 0, 0, top), 0, 0.1))) return;
      const least = tips.reduce((r: number, t: Tip) => Math.min(r, t.r), Infinity);
      const reach = new Reach(tri, least / 2);
      if (!passes.length) {
        const r = await run(seeSolid(reach, top, { ...q.ask, rough: rough! }), 0.1, 1);
        if (r) send({ no: q.no, what: 'see', seen: r.got.ok ? { ...r.got, scan: null } : r.got });
        return;
      }
      const bad = await run(seeGouge(reach, top, q.ask), 0.1, 0.4);
      if (bad?.got) return send({ no: q.no, what: 'see', seen: bad.got });
      const r = bad && (await run(seeScan(reach, top, { moves: q.ask.moves, tool: q.ask.tool, tips, passes, spec, left: q.ask.left, known: !!rough, mm: q.ask.mm }), 0.4, 1));
      if (r) send({ no: q.no, what: 'see', seen: { ok: true, rest: null, scan: r.got } });
    } catch (e) {
      if (own === now) send({ no: q.no, what: 'failed', why: (e as Error).message });
    }
  };
}
