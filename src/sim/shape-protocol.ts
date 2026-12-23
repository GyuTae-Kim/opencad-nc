/** 590차: 깎은 모양 견주기 워커(src/worker/shape.worker.ts)의 일과 돌려주는 것. 요청은 ShapeInput 그대로다 */
import { buildBottom, buildWalls, gridOrigin, takeDirtyTiles, type PlainArrays, type TileArrays } from './mesh';
import { compareShapes, type ShapeInput, type ShapeResult } from './shape';

export interface ShapeMesh {
  origin: [number, number, number];
  tiles: TileArrays[];
  /** 옆면과 바닥 */
  rest: PlainArrays[];
}

/** mesh = 칠한 소재(다른 곳이 없으면 null) */
export type ShapeReply = { type: 'progress'; done: number } | { type: 'done'; result: ShapeResult; mesh: ShapeMesh | null };

/** 끝까지 견주며 진행과 결과를 준다 */
export function* shapeReplies(input: ShapeInput): Generator<ShapeReply> {
  const g = compareShapes(input);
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
