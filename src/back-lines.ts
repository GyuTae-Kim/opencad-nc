/**
 * 656차: 도면의 선이 어느 면의 것인가(순수 셈) — 숨은선의 닫힌 윤곽은 대개 뒷면의 것이라 둘째 물림의 포켓으로 권하고, 쓸 수 없는 것에는 까닭을 준다. 선을 잇는 것은 outline.ts, 화면은 src/app/craft-back-ui.ts다.
 *
 * - **면마다의 겹**(sidesOf): 안팎은 같은 면의 선끼리만 센다. 전에는 모든 선을 함께 세어, 앞면의 포켓 밑에 있는 뒷면의 포켓을 「남길 섬」으로, 뒷면의 큰 포켓 위에 있는 앞면의 포켓을 섬으로 보았다.
 * - **저절로 넣지 않는다**: 고르는 것은 사람이다.
 *
 * | 까닭(why) | 뜻 |
 * |---|---|
 * | touch | 닫히지 않았고 두 끝이 앞면의 윤곽에 닿음. 겹친 변은 실선만 보이므로 그 변이 빠진 것이다 [윤곽의 번호] |
 * | open | 닫히지 않음 [한 끝의 X, Y] |
 * | cross | 스스로 가로지름 |
 * | same | 앞면의 윤곽과 똑같이 겹침: 끝까지 뚫린 것인지 양쪽에서 판 것인지 도면의 선으로는 모른다 |
 * | mix | 실선과 이어져 닫힘 |
 *
 * 일의 양: 윤곽의 깊이 × 수 + 숨은선의 것 × 네모가 겹치는 실선 윤곽의 토막 × 제 토막.
 */
import { windingOf, type Outline, type Outlines } from './outline';
import { distanceTo, meets } from './rest-curve';

export interface BackLine {
  /** 번호(1부터)와 이름 */
  no: number;
  id: string;
  circle: boolean;
  box: Outline['box'];
  layer: string;
  why: 'touch' | 'open' | 'cross' | 'same' | 'mix' | null;
  at: number[];
  /** 안에 남길 섬이 될 숨은선의 윤곽들 */
  isles: string[];
  /** 위에서 보아 겹치는 앞면의 포켓과 구멍의 번호 */
  over: number[];
}
/** 윤곽마다: 같은 면의 선만 센 겹과 바로 바깥의 것(없으면 -1), 뒷면의 것인가 */
export interface Sided {
  depth: number;
  parent: number;
  back: boolean;
}
export function sidesOf(loops: readonly Outline[]): Sided[] {
  // 실선이 하나도 없는 도면이면 숨은선이 뒷면이라는 뜻이 아니다
  const drawn = loops.some((l) => !l.dash);
  return loops.map((l) => {
    const back = drawn && l.dash === 'hidden';
    let [depth, parent, solid] = [0, -1, -1];
    for (let k = l.parent; k >= 0; k = loops[k]!.parent) {
      const o = loops[k]!;
      if (!o.dash) solid = k;
      // 뒷면에서도 부품의 둘레는 둘레다
      if (o.dash === 'center' || (drawn && (back ? !o.dash : o.dash))) continue;
      depth++;
      if (parent < 0) parent = k;
    }
    return back && solid >= 0 ? { depth: depth + 1, parent: parent < 0 ? solid : parent, back } : { depth, parent, back };
  });
}
/** 숨은선으로 그린 것들. join = 이을 거리 */
export function* backLines({ loops, open }: Pick<Outlines, 'loops' | 'open'>, join: number): Generator<void, BackLine[]> {
  const sides = sidesOf(loops);
  const out: BackLine[] = [];
  const row = (no: number, l: Pick<Outline, 'id' | 'box' | 'layer'>, why: BackLine['why'], ...at: number[]): BackLine => ({ no, id: l.id, circle: false, box: l.box, layer: l.layer, why, at, isles: [], over: [] });
  const apart = (a: Outline['box'], b: Outline['box'], by = 0): boolean => a[0] > b[2] + by || a[2] < b[0] - by || a[1] > b[3] + by || a[3] < b[1] - by;
  const first = (l: Pick<Outline, 'edges'>): [number, number] => [l.edges[0]!.ax, l.edges[0]!.ay];
  for (const [k, l] of loops.entries()) {
    yield;
    if (l.under || l.mix) out.push({ ...row(k + 1, l, l.under ? 'same' : 'mix'), circle: !!l.circle });
    if (l.dash !== 'hidden') continue;
    const over: number[] = [];
    for (const [j, o] of loops.entries()) {
      // 부품의 둘레와 겹치는 것은 당연하다
      if (o.dash || sides[j]!.depth % 2 === 0 || apart(l.box, o.box)) continue;
      if (windingOf(l.edges, ...first(o)) || windingOf(o.edges, ...first(l)) || l.edges.some((e) => o.edges.some((f) => meets(e, f).length > 0))) over.push(j + 1);
    }
    out.push({ ...row(k + 1, l, null), circle: !!l.circle, isles: loops.flatMap((q, j) => (q.dash === 'hidden' && sides[j]!.parent === k ? [q.id] : [])), over });
  }
  for (const [k, l] of open.entries()) {
    yield;
    if (l.dash !== 'hidden') continue;
    const no = loops.length + k + 1;
    if (l.closed) {
      out.push(row(no, l, 'cross'));
      continue;
    }
    const z = l.edges[l.edges.length - 1]!;
    const ends = [first(l), [z.bx, z.by]] as const;
    const on = loops.find((o) => !o.dash && !apart(l.box, o.box, join) && ends.every(([x, y]) => o.edges.some((e) => distanceTo(e, x, y) <= join)));
    out.push(on ? row(no, l, 'touch', loops.indexOf(on) + 1) : row(no, l, 'open', ...ends[0]));
  }
  return out;
}
