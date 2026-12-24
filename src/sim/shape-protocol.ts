/**
 * 590차: 깎은 모양 견주기 워커(src/worker/shape.worker.ts)의 일과 돌려주는 것.
 * 591차: 두 프로그램이면 요청은 ShapeInput 하나다. 목표 모양(STL · 3MF · OBJ)이면 먼저 파일(StlAsk)을 보내 읽은 것(stl)을 받고, 그것으로 소재와 격자를 정해 ShapeInput을 보낸다. 삼각형은 워커에만 둔다
 */
import { MAX_GRID_NODES } from './grid';
import { buildBottom, buildWalls, gridOrigin, takeDirtyTiles, type PlainArrays, type TileArrays } from './mesh';
import { compareFlip } from './flip';
import { compareSides } from './sides';
import { compareShapes, type ShapeInput, type ShapeResult } from './shape';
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
  stl: Blob;
  turn: ArrayLike<number> | null;
  /** 592차: 더한 프로그램마다 그 면으로 돌리는 회전 */
  more?: ArrayLike<number>[];
  /** 595차: 여럿 든 부품 가운데 하나만(번호). 없으면 모두 */
  part?: number;
}

/** mesh = 칠한 소재(다른 곳이 없으면 null), why = 읽거나 견주지 못한 까닭의 글 */
export type ShapeDone = { type: 'done'; result: ShapeResult; mesh: ShapeMesh | null };
export type ShapeReply = { type: 'stl'; look: StlLook } | { type: 'progress'; done: number } | ShapeDone | { type: 'failed'; why: string };

/** 요청 하나씩: 파일이면 읽어 두고, 견주기면 끝까지. 답을 보낸다(거절된 약속은 부르는 쪽의 onerror로 가지 않아 실패도 답으로 보낸다) */
export function shapeJob(send: (m: ShapeReply) => void): (ask: ShapeInput | StlAsk) => Promise<void> {
  let stl: Stl | undefined;
  return async (ask) => {
    try {
      if ('stl' in ask) {
        stl = onlyPart(await readTarget(await ask.stl.arrayBuffer()), ask.part ?? -1);
        send({ type: 'stl', look: { ...lookStl(stl, ask.turn, MAX_GRID_NODES), ...(ask.more ? { more: ask.more.map((m) => boxOf(stl!, m)) } : {}) } });
      } else for (const m of shapeReplies(ask, stl)) send(m);
    } catch (e) {
      send({ type: 'failed', why: e instanceof Error ? e.message || e.name : String(e) });
    }
  };
}

/** 끝까지 견주며 진행과 결과를 준다 */
export function* shapeReplies(input: ShapeInput, stl?: Stl): Generator<ShapeReply> {
  const g = input.seats ? fitSeats(input, stl!) : input.across ? compareSides(input, stl!) : input.flip ? compareFlip(input, stl!) : compareShapes(input, stl);
  for (;;) {
    const r = g.next();
    if (!r.done) {
      yield { type: 'progress', done: r.value };
      continue;
    }
    const { result, grid, under, paint, mesh: carved } = r.value;
    let mesh: ShapeMesh | null = null;
    if (carved && result.places.length) mesh = { ...(paint ? { goal: paint } : {}), origin: gridOrigin(grid!), ...carved };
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
