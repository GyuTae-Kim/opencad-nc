/** 595차: 목표 모양과 견준 말을 글로 — tests/target595.test.ts(3MF) · obj595.test.ts(OBJ, 삼각형의 차례)가 함께 쓴다 */
import { plainText } from '../src/app/filetext';
import { parseForView } from '../src/app/payload';
import { goalSetup, goalTurns, type GoalPlace, type ShapeDoc } from '../src/app/shape-setup';
import { compareFlip } from '../src/sim/flip';
import { MAX_GRID_NODES } from '../src/sim/grid';
import { compareShapes, type ShapeResult } from '../src/sim/shape';
import { boxOf, lookStl, type Stl, type TargetUnit } from '../src/sim/target';
import { boxes, type Tri } from './stl-parts';

const read = (t: string): ShapeDoc => {
  const r = parseForView('a.nc', new TextEncoder().encode(t), { turns: true, part: true });
  return { nc: r.nc ?? null, mpr: null, scene: r.scene } as ShapeDoc;
};
export interface Options {
  unit?: TargetUnit;
  cells?: number;
  shift?: number[];
  below?: string;
}
export interface Got {
  said: string;
  result: ShapeResult | null;
  doubts: string[];
  notes: string[];
}
/** 프로그램을 끝까지 깎아 목표와 견준 말: 부피 넷과 자리마다의 줄(소수 다섯째 자리까지) */
export function compare(nc: string, stl: Stl, stock: readonly number[], { unit = 'mm', cells = 40, shift = [0, 0, 0], below }: Options = {}): Got {
  const d = read(nc);
  const at: GoalPlace = { unit, shift, tol: d.nc!.units === 'mm' ? 0.05 : 0.002, ...(below ? { more: [{ doc: read(below), pose: { up: 1, turn: 0 }, shift: [0, 30, -6] }] } : {}) };
  const { turn, more } = goalTurns(d, at);
  const look = { ...lookStl(stl, turn, MAX_GRID_NODES), ...(more ? { more: more.map((m) => boxOf(stl, m)) } : {}) };
  const { ready } = goalSetup(d, look, at, { tools: {}, stock: () => ({ min: stock.slice(0, 3), max: stock.slice(3) }) as never, wcs: String, phone: false, cells });
  if (!('input' in ready)) return { said: plainText(ready), result: null, doubts: [], notes: [] };
  const run = (ready.input.flip ? compareFlip : compareShapes)(ready.input, stl);
  for (;;) {
    const s = run.next();
    if (!s.done) continue;
    const r = s.value.result;
    const f = (l: readonly number[]): string => l.map((v) => (Math.round(v * 1e5) / 1e5 + 0).toFixed(4)).join(' ');
    return {
      said: [f([r.more, r.less, r.rest, r.held ?? 0]), ...r.places.map((p) => `${p.more ? '+' : '-'}${p.tab ? '탭' : ''}${p.side ?? ''} ${f([p.volume, p.depth, ...p.at, ...p.min, ...p.max])}`)].join('\n'),
      result: r,
      doubts: ready.doubts.map((x) => plainText(x.text)),
      notes: ready.notes.map((x) => plainText(x)),
    };
  }
}

/** 삼각형마다 가장 작은 꼭짓점부터(방향은 그대로) */
export function listed(s: Stl, f = 1): string[] {
  const out = new Float64Array(9);
  return Array.from({ length: s.count }, (_, i) => {
    s.at(i, out);
    const p = [0, 3, 6].map((k) => Array.from(out.subarray(k, k + 3), (v) => (Math.round(v * f * 1e6) / 1e6 + 0).toFixed(5)).join(' '));
    const k = p.indexOf([...p].sort()[0]!);
    return [p[k], p[(k + 1) % 3], p[(k + 2) % 3]].join(' / ');
  }).sort();
}
export const truth = (t: readonly Tri[]): string[] => listed({ count: t.length, at: (i, out) => out.set(t[i]!) } as Stl);

export const HEAD = '%\nO1\n(T1 D=10. CR=0. - FLAT END MILL)\n(T2 D=4. CR=0. - FLAT END MILL)\nG21 G90 G17 G54\n';
export const path = (t: number, p: readonly (readonly number[])[]): string => `T${t} M6\nG0 Z20.\nG0 X${p[0]![0]} Y${p[0]![1]}\nG1 Z${p[0]![2]} F200\n${p.slice(1).map((q) => `G1 X${q[0]} Y${q[1]} Z${q[2]}\n`).join('')}G0 Z20.\n`;
/** 판 40 × 30 × 6에 주머니 12 × 8 × 3. 아랫변에 폭 4인 탭(두께 2)을 남기고 따고, 주머니는 1 더 깊게 판다 */
export const PART = boxes([[0, 0, -6, 40, 30, 0, 1], [10, 10, -3, 22, 18, 0, 0]]);
export const STOCK = [-16, -16, -6, 56, 46, 0];
export const NC = `${HEAD}${path(1, [[-5, -5, -6.4], [13, -5, -6.4], [13, -5, -4], [27, -5, -4], [27, -5, -6.4], [45, -5, -6.4], [45, 35, -6.4], [-5, 35, -6.4], [-5, -5, -6.4]])}${path(2, [[12, 12, -4], [20, 12, -4], [20, 14, -4], [12, 14, -4], [12, 16, -4], [20, 16, -4]])}M30\n%\n`;
