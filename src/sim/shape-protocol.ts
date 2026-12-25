/**
 * 590차: 깎은 모양 견주기 워커(src/worker/shape.worker.ts)의 일과 돌려주는 것.
 * 591차: 두 프로그램이면 요청은 ShapeInput 하나다. 목표 모양(STL · 3MF · OBJ)이면 먼저 파일(StlAsk)을 보내 읽은 것(stl)을 받고, 그것으로 소재와 격자를 정해 ShapeInput을 보낸다. 삼각형은 워커에만 둔다
 * 604차: 목표 모양과 견주는 워커는 답을 준 뒤에도 남아, 읽은 파일과 깎은 높이(keep.ts)를 다음 요청에 쓴다. 요청마다 끝을 알리는 답(progress가 아닌 것)이 꼭 하나씩 차례대로 간다 —
 * 셈하는 동안 그만두라고 하거나(null) 새 요청이 오면 앞의 것은 stopped로 끝낸다. 앞의 것이 이미 끝까지 깎은 물림은 간직되어 새 요청이 쓴다
 * 606차: ShapeInput.ahead면 성긴 칸으로 견준 어림(rough)을 끝을 알리는 답에 앞서 한 번 보낸다. 고운 답은 그것과 상관없이 전과 같은 셈이다
 */
import { MAX_GRID_NODES } from './grid';
import { buildBottom, buildWalls, gridOrigin, takeDirtyTiles, type PlainArrays, type TileArrays } from './mesh';
import { compareFlip } from './flip';
import { Keep } from './keep';
import { compareSides } from './sides';
import { coarser, compareShapes, type ShapeInput, type ShapeResult } from './shape';
import { fitSeats } from './seat-fit';
import type { SidePaint } from './side-paint';
import { boxOf, lookStl, type Stl, type StlLook } from './target';
import { onlyPart, readTarget } from './target-read';

export interface ShapeMesh {
  origin: [number, number, number];
  tiles: TileArrays[];
  /** 옆면과 바닥 */
  rest: PlainArrays[];
  /** 592차: 바닥 대신 아래에서 깎은 면(아래에서 본 좌표 그대로 — Z의 부호를 뒤집어 놓는다) */
  under?: TileArrays[];
  /** 600차: 옆의 자리가 있으면 그것을 칠한 목표 모양(원점은 같다) */
  goal?: SidePaint;
}

/** 목표 모양 파일과, 견줄 면으로 돌리는 회전(장면 → 면의 3 × 3, 똑바로 선 면이면 null) */
export interface StlAsk {
  /** 604차: null이면 앞서 읽은 그 파일 */
  stl: Blob | null;
  turn: ArrayLike<number> | null;
  /** 592차: 더한 프로그램마다 그 면으로 돌리는 회전 */
  more?: ArrayLike<number>[];
  /** 595차: 여럿 든 부품 가운데 하나만(번호). 없으면 모두 */
  part?: number;
}

/** mesh = 칠한 소재(다른 곳이 없으면 null), kept = 604차: 다음 요청에 쓸 것을 간직했다(ShapeInput.keep일 때만), why = 읽거나 견주지 못한 까닭의 글 */
export type ShapeDone = { type: 'done'; result: ShapeResult; mesh: ShapeMesh | null; kept?: boolean };
/** 606차: 성긴 칸(한 변 cell)으로 먼저 견준 어림 */
export type ShapeRough = { type: 'rough'; result: ShapeResult; mesh: ShapeMesh | null; cell: number };
export type ShapeReply = { type: 'stl'; look: StlLook } | { type: 'progress'; done: number } | ShapeRough | ShapeDone | { type: 'failed'; why: string } | { type: 'stopped' };

/** 셈하는 동안의 답인가(아니면 그 요청의 끝을 알리는 답이다) */
const midway = (m: ShapeReply): m is Extract<ShapeReply, { type: 'progress' | 'rough' }> => m.type === 'progress' || m.type === 'rough';

/** 새 요청이 왔는지 보는 사이(ms) */
const LOOK = 40;
/** 606차: 성긴 셈이 간직하는 것의 한도 = 모두의 1/SMALL(칸이 1/16이다) */
const SMALL = 8;

/**
 * 요청 하나씩: 파일이면 읽어 두고, 견주기면 끝까지. 답을 보낸다(거절된 약속은 부르는 쪽의 onerror로 가지 않아 실패도 답으로 보낸다).
 * turn = 쌓인 요청을 받을 틈을 준다(워커). 없으면 견주기를 그 자리에서 끝까지 한다
 */
export function shapeJob(send: (m: ShapeReply) => void, turn?: () => Promise<void>): (ask: ShapeInput | StlAsk | null) => Promise<void> {
  let stl: Stl | undefined;
  let keep: Keep | undefined;
  let bytes = 0;
  /** 지금 요청의 번호와, 아직 끝을 알리지 않았나 */
  let [now, busy] = [0, false];
  /** 읽은 파일을 훑은 답(돌린 방향마다) */
  const looks = new Map<string, unknown>();
  const seen = <T>(kind: string, m: ArrayLike<number> | null, make: () => T): T => {
    const key = `${kind} ${m ? Array.from(m).join() : ''}`;
    if (!looks.has(key)) looks.set(key, make());
    return looks.get(key) as T;
  };
  return async (ask) => {
    if (busy) send({ type: 'stopped' });
    busy = !!ask;
    const no = ++now;
    if (!ask) return;
    const say = (m: ShapeReply): void => {
      if (!midway(m)) busy = false;
      send(m);
    };
    try {
      if ('stl' in ask) {
        if (ask.stl) {
          [stl, keep] = [undefined, undefined];
          looks.clear();
          const data = await ask.stl.arrayBuffer();
          const read = onlyPart(await readTarget(data), ask.part ?? -1);
          if (no !== now) return;
          [stl, bytes] = [read, data.byteLength];
        }
        const file = stl!;
        say({ type: 'stl', look: { ...seen('look', ask.turn, () => lookStl(file, ask.turn, MAX_GRID_NODES)), ...(ask.more ? { more: ask.more.map((m) => seen('box', m, () => boxOf(file, m))) } : {}) } });
        return;
      }
      if (ask.keep) {
        keep ??= new Keep(ask.keep);
        [keep.room, keep.file] = [ask.keep, bytes];
      }
      let due = performance.now() + LOOK;
      const store = ask.keep ? keep : undefined;
      if (store) store.rough ??= new Keep(ask.keep! / SMALL);
      const all = function* (): Generator<ShapeReply> {
        if (ask.ahead) yield* early(ask, stl!, store?.rough ?? undefined);
        yield* shapeReplies(ask, stl, store);
      };
      for (const m of all()) {
        say(m.type === 'done' && ask.keep ? { ...m, kept: keep!.settle() } : m);
        if (m.type !== 'progress' || !turn || performance.now() < due) continue;
        await turn();
        if (no !== now) return;
        due = performance.now() + LOOK;
      }
    } catch (e) {
      if (no === now) say({ type: 'failed', why: e instanceof Error ? e.message || e.name : String(e) });
    }
  };
}

/** 606차: 성긴 칸으로 먼저 견준다. 여기서 메모리가 모자라면 어림 없이 고운 셈으로 넘어간다 */
function* early(ask: ShapeInput, stl: Stl, keep?: Keep): Generator<ShapeReply> {
  const input = coarser(ask);
  try {
    for (const m of shapeReplies(input, stl, keep)) {
      if (m.type !== 'done') {
        // 진행은 고운 셈의 것이다. 새 요청이 왔는지 볼 틈만 준다
        yield { type: 'progress', done: 0 };
        continue;
      }
      keep?.settle();
      const { spec, across = [] } = input;
      yield { type: 'rough', result: m.result, mesh: m.mesh, cell: [spec, ...across].reduce((c, s) => (s ? Math.max(c, s.dx, s.dy) : c), 0) };
    }
  } catch {
    // 고운 셈이 까닭을 말한다
  }
}

/** 끝까지 견주며 진행과 결과를 준다. keep = 604차: 간직한 것(여기에 더 담는다) */
export function* shapeReplies(input: ShapeInput, stl?: Stl, keep?: Keep): Generator<ShapeReply> {
  const g = input.seats ? fitSeats(input, stl!) : input.across ? compareSides(input, stl!, keep) : input.flip ? compareFlip(input, stl!, keep) : compareShapes(input, stl, keep);
  for (;;) {
    const r = g.next();
    if (!r.done) {
      yield { type: 'progress', done: r.value };
      continue;
    }
    const { result, grid, under, paint, mesh: carved } = r.value;
    let mesh: ShapeMesh | null = null;
    if (input.skip === 'mesh') mesh = null;
    else if (carved && result.places.length) mesh = { ...(paint ? { goal: paint } : {}), origin: gridOrigin(grid!), ...carved };
    else if (grid && result.places.length) {
      const origin = gridOrigin(grid);
      grid.dirty.fill(1);
      const tiles = takeDirtyTiles(grid, origin, 'stock');
      under?.dirty.fill(1);
      mesh = under ? { origin, tiles, rest: [buildWalls(grid, origin, 'stock', under)], under: takeDirtyTiles(under, [origin[0], origin[1], -origin[2]], 'stock') } : { origin, tiles, rest: [buildWalls(grid, origin, 'stock'), buildBottom(grid, origin)] };
    }
    yield { type: 'done', result, mesh };
    return;
  }
}
