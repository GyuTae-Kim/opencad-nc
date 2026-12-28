/**
 * 647차: 소재를 어림한 문서에서, 급속이 틀림없이 소재를 지나는가(순수 셈).
 *
 * 밀링의 어림한 소재는 절삭 범위를 모두 담은 상자다. 밖에서 들어가는 길까지 담으므로, 소재 옆으로 내려온 멀쩡한 급속도 소재를 지난 것처럼 보인다. 그래서 틀림없이 살이 있는 상자(sure)를 따로 잡고, 거기에 닿지 않는 급속은 갈라 말한다(loose).
 *
 * sure는 이렇게 잡는다. 소재는 축에 나란한 네모이므로, 소재 안이 틀림없는 두 데가 든 상자는 모두 소재다:
 * - 구멍을 낸 자리(드릴 사이클, 내려갔다가 곧장 올라온 이송)
 * - 이어 깎은 길에서 옆으로 간 첫 이동과 끝 이동(밖에서 들어가고 나가는 길일 수 있다)을 뺀 나머지의 범위를 공구 지름만큼 줄인 것. 바깥 둘레를 돈 길이면 부품의 속이고, 포켓이면 그 안이다
 *
 * 들어가는 길이 시작하는 자리는 그 길의 어느 한쪽 끝에 있으므로, 반지름만 줄여도 거기서 날의 원이 상자에 닿지 않는다. 지름만큼 줄이는 것은 윗면을 깎는 길 때문이다: 소재의 끝을 반지름보다 더 지나가므로, 반지름만 줄이면 상자가 소재 밖으로 그만큼 나간다.
 *
 * 선반의 어림한 소재는 봉이나 관이다(turnSure). 봉의 굵기는 어디나 같으므로, 축을 따라 깎은 바깥 길 가운데 가장 큰 반지름보다 안쪽은 어디서나 틀림없는 살이다. 구멍도 마찬가지로, 안을 깎은 길 가운데 가장 작은 반지름보다 바깥은 살이다.
 *
 * 일의 양: 이동 수 한 번. 급속마다는 상자의 수(자리의 수)만큼.
 */
import { toFacePoint } from './face';
import { FLAG_MACHINE_EST, FLAG_START_EST, MOVE_ARC, MOVE_DRILL, MOVE_FEED, MOVE_RAPID } from '../model';
import type { SimMoves } from './engine';

type Moves = Pick<SimMoves, 'count' | 'kind' | 'points' | 'tool' | 'flags' | 'back'>;

/** 틀림없이 소재인 상자 [작은 X, 큰 X, 작은 Y, 큰 Y](없으면 빈 배열). own = 볼 이동(자리가 여럿일 때) */
export function sureBox(m: Moves, radius: (tool: number) => number, own: (i: number) => boolean = () => true): number[] {
  const all = [Infinity, -Infinity, Infinity, -Infinity];
  const tools = new Map<number, number[]>();
  const add = (b: number[], x: number, y: number): void => void ([b[0], b[1], b[2], b[3]] = [Math.min(b[0]!, x), Math.max(b[1]!, x), Math.min(b[2]!, y), Math.max(b[3]!, y)]);
  const w = new Float64Array(6);
  /** 이어 깎는 길: 옆으로 간 이동의 수, 아직 끝인지 모르는 이동의 두 끝, 내려간 것 */
  let [sides, dug, x0, y0, x1, y1, tool] = [0, false, 0, 0, 0, 0, NaN];
  const end = (): void => {
    if (!sides && dug) add(all, x1, y1);
    [sides, dug] = [0, false];
  };
  for (let i = 0; i < m.count; i++) {
    const kind = m.kind[i]!;
    if ((kind !== MOVE_FEED && kind !== MOVE_ARC && kind !== MOVE_DRILL) || m.flags[i]! & (FLAG_MACHINE_EST | FLAG_START_EST) || !own(i)) {
      end();
      continue;
    }
    for (const k of [0, 3]) {
      if (m.back) toFacePoint(m.back, m.points[i * 3 + k]!, m.points[i * 3 + k + 1]!, m.points[i * 3 + k + 2]!, w, k);
      else for (let q = 0; q < 3; q++) w[k + q] = m.points[i * 3 + k + q]!;
    }
    if (kind === MOVE_DRILL) {
      add(all, w[3]!, w[4]!);
      continue;
    }
    if (m.tool[i] !== tool) end();
    tool = m.tool[i]!;
    if (Math.hypot(w[3]! - w[0]!, w[4]! - w[1]!) <= 1e-9 && kind === MOVE_FEED) {
      if (w[5]! < w[2]!) dug = true;
      if (!sides) [x1, y1] = [w[3]!, w[4]!];
      continue;
    }
    if (++sides > 2) {
      let b = tools.get(tool);
      if (!b) tools.set(tool, (b = [Infinity, -Infinity, Infinity, -Infinity]));
      add(b, x0, y0);
      add(b, x1, y1);
    }
    [x0, y0, x1, y1] = [w[0]!, w[1]!, w[3]!, w[4]!];
  }
  end();
  for (const [t, b] of tools) {
    const d = 2 * radius(t);
    if (b[1]! - b[0]! < 2 * d || b[3]! - b[2]! < 2 * d) continue;
    add(all, b[0]! + d, b[2]! + d);
    add(all, b[1]! - d, b[3]! - d);
  }
  return all[0]! <= all[1]! ? all : [];
}

/** 선분에서 네모까지의 거리 */
function apart(ax: number, ay: number, bx: number, by: number, b: readonly number[], at: number): number {
  const [x0, x1, y0, y1] = [b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!];
  const [dx, dy] = [bx - ax, by - ay];
  // 볼록한 함수라 셋으로 나눠 가장 가까운 데를 찾는다
  const f = (t: number): number => Math.hypot(Math.max(0, x0 - ax - dx * t, ax + dx * t - x1), Math.max(0, y0 - ay - dy * t, ay + dy * t - y1));
  let [lo, hi] = [0, 1];
  if (dx || dy)
    for (let k = 0; k < 60; k++) {
      const [u, v] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
      if (f(u) <= f(v)) hi = v;
      else lo = u;
    }
  return Math.min(f(0), f(1), f(lo));
}

/**
 * 소재를 어림한 문서의 급속 i(-1 = 첫 이동 앞의 것)가 틀림없는 데(m.guess)에 닿지 않는가: 소재를 지났는지는 실제 크기를 알아야 한다.
 * top = 소재의 윗면(그 위를 지나는 길은 보지 않는다), r = 공구 반지름. 길을 모르는 급속은 온 자리만 본다
 */
export function looseRapid(m: SimMoves, i: number, r: number, top: number, tol: number): boolean {
  const { guess, back } = m;
  if (!guess) return false;
  const w = new Float64Array(6);
  const from = i < 0 ? 0 : i * 3;
  const only = i < 0 ? 0 : m.flags[i]! & (FLAG_MACHINE_EST | FLAG_START_EST) ? 3 : -1;
  for (const k of [0, 3]) {
    const o = from + (only < 0 ? k : only);
    if (back) toFacePoint(back, m.points[o]!, m.points[o + 1]!, m.points[o + 2]!, w, k);
    else for (let q = 0; q < 3; q++) w[k + q] = m.points[o + q]!;
  }
  let [ax, ay, az, bx, by, bz] = w as unknown as [number, number, number, number, number, number];
  // 윗면보다 위에 있는 몫은 뺀다
  if (az > top && bz < top) [ax, ay, az] = [ax + ((bx - ax) * (az - top)) / (az - bz), ay + ((by - ay) * (az - top)) / (az - bz), top];
  else if (bz > top && az < top) [bx, by, bz] = [bx + ((ax - bx) * (bz - top)) / (bz - az), by + ((ay - by) * (bz - top)) / (bz - az), top];
  for (let k = 0; k < guess.length; k += 4) if (apart(ax, ay, bx, by, guess, k) < r - tol) return false;
  return true;
}

/** 선반의 어림한 소재에서 틀림없는 데: outside보다 안쪽(축 쪽), inside보다 바깥쪽, front보다 척 쪽 */
export interface TurnSure {
  outside: number;
  inside: number;
  front: number;
}
interface TurnSureTool {
  flip: 1 | -1;
  kind: string;
  inside: boolean;
  size: number;
}
/** 일의 양: 이동 수 */
export function turnSure(m: Moves, toolOf: (n: number) => TurnSureTool | null, threads: ArrayLike<number>, stock: { front: number }, mm: number): TurnSure {
  let [outside, inside, low, high, faced] = [0, Infinity, -Infinity, -Infinity, false];
  let th = 0;
  for (let i = 0; i < m.count; i++) {
    while (th + 1 < threads.length && threads[th + 1]! <= i) th += 2;
    if (m.kind[i] === MOVE_RAPID || m.flags[i]! & (FLAG_MACHINE_EST | FLAG_START_EST) || (th < threads.length && threads[th]! <= i)) continue;
    const t = toolOf(m.tool[i]!);
    const o = i * 3;
    if (!t || t.kind === 'face' || Math.abs(m.points[o + 1]!) > 1e-6 || Math.abs(m.points[o + 4]!) > 1e-6) continue;
    const [x0, z0, x1, z1] = [t.flip * m.points[o]!, m.points[o + 2]!, t.flip * m.points[o + 3]!, m.points[o + 5]!];
    if (t.kind === 'drill') {
      if (Math.abs(x1) < 1e-6 && t.size > 0) [outside, inside] = [Math.max(outside, t.size / 2), Math.min(inside, t.size / 2)];
      continue;
    }
    const along = Math.abs(z1 - z0) > 1e-9;
    if (t.inside) {
      if (along) inside = Math.min(inside, Math.max(x0, x1));
      continue;
    }
    high = Math.max(high, z0, z1);
    if (along) low = Math.max(low, Math.min(z0, z1));
    else if (t.kind === 'turn' && x1 < x0 && Math.abs(z0 - stock.front) <= mm + 1e-9) faced = true;
    // 홈의 바닥보다 안쪽도 살이다
    if (along || t.kind === 'groove') outside = Math.max(outside, Math.min(x0, x1));
  }
  // 앞면은 깎은 자리나 Z0으로 어림한다. 그 밖에는 다가간 자리까지 담았을 수 있다
  const known = faced || stock.front <= mm || stock.front < high - 1e-6;
  return { outside, inside, front: known ? stock.front - (faced ? mm : 0) : low };
}
