/**
 * 590차: 깎은 모양 견주기 워커(src/worker/shape.worker.ts)의 일과 돌려주는 것.
 * 591차: 두 프로그램이면 요청은 ShapeInput 하나다. 목표 모양(STL)이면 먼저 파일(StlAsk)을 보내 읽은 것(stl)을 받고, 그것으로 소재와 격자를 정해 ShapeInput을 보낸다. 삼각형은 워커에만 둔다
 */
import { MAX_GRID_NODES } from './grid';
import { buildBottom, buildWalls, gridOrigin, takeDirtyTiles, type PlainArrays, type TileArrays } from './mesh';
import { compareShapes, type ShapeInput, type ShapeResult } from './shape';
import { lookStl, readStl, type Stl, type StlLook } from './target';

export interface ShapeMesh {
  origin: [number, number, number];
  tiles: TileArrays[];
  /** 옆면과 바닥 */
  rest: PlainArrays[];
}

/** 목표 모양 파일과, 견줄 면으로 돌리는 회전(장면 → 면의 3 × 3, 똑바로 선 면이면 null) */
export interface StlAsk {
  stl: Blob;
  turn: ArrayLike<number> | null;
}

/** mesh = 칠한 소재(다른 곳이 없으면 null), why = 읽거나 견주지 못한 까닭의 글 */
export type ShapeReply = { type: 'stl'; look: StlLook } | { type: 'progress'; done: number } | { type: 'done'; result: ShapeResult; mesh: ShapeMesh | null } | { type: 'failed'; why: string };

/** 요청 하나씩: 파일이면 읽어 두고, 견주기면 끝까지. 답을 보낸다(거절된 약속은 부르는 쪽의 onerror로 가지 않아 실패도 답으로 보낸다) */
export function shapeJob(send: (m: ShapeReply) => void): (ask: ShapeInput | StlAsk) => Promise<void> {
  let stl: Stl | undefined;
  return async (ask) => {
    try {
      if ('stl' in ask) {
        stl = readStl(await ask.stl.arrayBuffer());
        send({ type: 'stl', look: lookStl(stl, ask.turn, MAX_GRID_NODES) });
      } else for (const m of shapeReplies(ask, stl)) send(m);
    } catch (e) {
      send({ type: 'failed', why: e instanceof Error ? e.message || e.name : String(e) });
    }
  };
}

/** 끝까지 견주며 진행과 결과를 준다 */
export function* shapeReplies(input: ShapeInput, stl?: Stl): Generator<ShapeReply> {
  const g = compareShapes(input, stl);
  for (;;) {
    const r = g.next();
    if (!r.done) {
      yield { type: 'progress', done: r.value };
      continue;
    }
    const { result, grid } = r.value;
    let mesh: ShapeMesh | null = null;
    if (grid && result.places.length) {
      const origin = gridOrigin(grid);
      grid.dirty.fill(1);
      mesh = { origin, tiles: takeDirtyTiles(grid, origin, 'stock'), rest: [buildWalls(grid, origin, 'stock'), buildBottom(grid, origin)] };
    }
    yield { type: 'done', result, mesh };
    return;
  }
}
