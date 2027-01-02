/**
 * 657차: 새긴 글자를 다시 읽은 길에서 도로 읽는다(순수 셈). 가공 짓기의 확인(craft-check.ts)이 부른다.
 *
 * | 보는 것 | 어떻게 |
 * |---|---|
 * | 글자(letter) | 이송으로 깎은 토막마다 그 글자가 놓일 데의 좌표로 되돌려 획의 표(stroke-font.ts)와 견준다: 길이 모두 획 위에 있고, 획의 모든 점을 바닥까지 지났다. 처음 나온 글자는 표의 다른 글자들과도 견줘, 가장 닮은 것이 그 글자인지 본다 |
 * | 층(step) | 깎은 점마다 그 자리를 앞서 지난 가장 낮은 높이에서 얼마나 더 내려갔나 |
 * | 바닥(deep) | 가장 깊은 데가 윗면 − 넣은 깊이. 층과 바닥의 높이는 0.003 mm 안에서 본다 |
 * | 이송(state) | 내려갈 때와 옆으로 갈 때의 이송이 저마다 넣은 값이다 |
 * | 급속(drag) | 옆으로 가는 급속이 윗면보다 높다. 가는 끝이 긁은 자국은 소재를 깎아 보는 격자의 칸보다 좁아 거기서는 보이지 않는다 |
 *
 * 글자가 놓일 데는 길을 지은 셈(craft-letter.ts)을 부르지 않고 여기서 따로 낸다: 밑줄의 처음과, 글이 가는 쪽과 그 왼쪽(글자의 위)의 두 방향. 두 방향이 늘 반시계로 직각이므로, 거울에 비친 글자는 표의 어느 글자와도 맞지 않는다.
 *
 * 일의 양: 토막 수 × 글자의 획 수. 처음 나온 글자마다 표의 글자 수를 곱한다.
 */
import type { CraftCut, CraftPart } from './craft';
import { cutsIn } from './craft-draw-check';
import { MOVE_RAPID, type NcArcs, type NcMoves } from './model';
import { distanceTo, lengthOf, pointAt, type Edge, type P2 } from './rest-curve';
import { LETTERS, UNITS, glyphOf, lettersIn } from './stroke-font';

export type LetterFault = 'letter' | 'deep' | 'step' | 'drag' | 'state';
type LetterSeen = { fault: LetterFault; line: number } | { count: number; floor: number; step: number; said: string[] };

/** 글자 하나가 놓일 데: 밑줄의 왼쪽 점과 글이 가는 쪽. 위는 그 왼쪽이다 */
interface Frame {
  spot: number;
  /** 앞에 빈칸이 몇인가 */
  lead: number;
  c: string;
  o: P2;
  u: P2;
}
function* frames(p: CraftPart, wide: number): Generator<Frame> {
  const { spots, high, gap, align, turn, arc } = p.letter!;
  const rad = Math.PI / 180;
  for (const [spot, { x, y, text }] of spots.entries()) {
    const l = lettersIn(text);
    const w = l.map((c) => (glyphOf(c)!.wide / UNITS) * high);
    /** 글자의 가운데가 밑줄을 따라 글의 처음에서 얼마나 가 있나 */
    const mids = w.map((v, i) => w.slice(0, i).reduce((q, a) => q + a, 0) + i * (gap + wide) + v / 2);
    const all = mids[mids.length - 1]! + w[w.length - 1]! / 2;
    const shift = align < 0 ? 0 : align > 0 ? all : all / 2;
    let lead = 0;
    for (const [i, c] of l.entries()) {
      if (c === ' ') {
        lead++;
        continue;
      }
      const s = mids[i]! - shift;
      /** 글이 가는 쪽의 각 */
      const go = !arc ? turn : arc.out ? turn - 90 - s / arc.r / rad : turn + 90 + s / arc.r / rad;
      const u = [Math.cos(go * rad), Math.sin(go * rad)] as const;
      // 원호면 밑줄의 점은 가운데에서 글자의 위(또는 아래) 쪽으로 반지름만큼이다
      const m = !arc ? [x + s * u[0], y + s * u[1]] : arc.out ? [x - arc.r * u[1], y + arc.r * u[0]] : [x + arc.r * u[1], y - arc.r * u[0]];
      yield { spot, lead, c, o: [m[0]! - (w[i]! / 2) * u[0], m[1]! - (w[i]! / 2) * u[1]], u };
      lead = 0;
    }
  }
}
const far = (l: readonly Edge[], [x, y]: P2): number => l.reduce((q, e) => Math.min(q, distanceTo(e, x, y)), Infinity);
/** 토막의 점들. 글자의 좌표로는 1(높이의 1/20)마다 */
function* dots(l: readonly Edge[], gap: number): Generator<P2> {
  for (const e of l) {
    const n = Math.max(1, Math.ceil(lengthOf(e) / gap));
    for (let k = 0; k <= n; k++) yield pointAt(e, k / n);
  }
}

export function* measureLetters(p: CraftPart, cut: CraftCut, b: { from: number; to: number }, m: Pick<NcMoves, 'count' | 'kind' | 'points' | 'line' | 'arc' | 'feed'>, arcs: Pick<NcArcs, 'center' | 'sweep'>, tol: number): Generator<void, LetterSeen> {
  const { high, deep } = p.letter!;
  const want = cut.top - deep;
  const k = high / UNITS;
  /** 높이가 어긋나도 되는 만큼: 깊이가 0.02 mm뿐인 새김도 있어 적는 자리의 반올림(0.001 mm · 0.0001 inch)만 봐준다 */
  const near = 0.3 * tol;
  // ── 급속은 윗면보다 높이 건너가고, 이송은 내려갈 때와 옆으로 갈 때가 넣은 값이다 ──
  for (let i = 0; i < m.count; i++) {
    const line = m.line[i]!;
    if (line < b.from || line >= b.to) continue;
    const at = (j: number): number => m.points[i * 3 + j]!;
    if (m.kind[i] !== MOVE_RAPID) {
      const feed = Math.hypot(at(3) - at(0), at(4) - at(1)) > tol / 100 || m.arc[i]! >= 0 ? p.tool.feed : p.tool.plunge;
      if (Math.abs(m.feed[i]! - feed) > 1e-3 * Math.max(1, feed)) return { fault: 'state', line };
      continue;
    }
    if (Math.min(at(2), at(5)) < cut.top + tol / 2 && (Math.hypot(at(3) - at(0), at(4) - at(1)) > tol / 100 || at(5) < at(2))) return { fault: 'drag', line };
  }
  yield;
  // ── 글자마다 ──
  const known = new Set<string>();
  const said: string[] = [];
  const list = frames(p, cut.letter!.wide);
  let now = list.next();
  let [count, floor, step, n] = [0, Infinity, 0, 0];
  /** 지금 글자에서 깎은 토막들(작업 좌표)과 높이 */
  let own: { e: Edge; z: number }[] = [];
  const home = ({ o, u }: Frame, [x, y]: P2): P2 => [((x - o[0]) * u[0] + (y - o[1]) * u[1]) / k, ((y - o[1]) * u[0] - (x - o[0]) * u[1]) / k];
  /** 글자의 좌표에서 어긋나도 되는 만큼 */
  const slip = tol / k;
  const strokes = (c: string): Edge[] => glyphOf(c)!.strokes.flat() as Edge[];
  const fits = (f: Frame, e: Edge): boolean => {
    const l = strokes(f.c);
    for (const q of dots([e], k)) if (far(l, home(f, q)) > slip) return false;
    return true;
  };
  /** 다 지난 글자: 획의 모든 점이 바닥에 있나, 표에서 가장 닮은 글자인가 */
  const close = (f: Frame): boolean => {
    const low = own.flatMap((q) => (q.z < want + near ? [q.e] : []));
    const back = ({ o, u }: Frame, [x, y]: P2): P2 => [o[0] + k * (x * u[0] - y * u[1]), o[1] + k * (x * u[1] + y * u[0])];
    for (const q of dots(strokes(f.c), 1)) if (far(low, back(f, q)) > tol) return false;
    if (!known.has(f.c)) {
      known.add(f.c);
      const seen = [...dots(low, k)].map((q) => home(f, q));
      const miss = (c: string): number => {
        const l = strokes(c);
        return Math.max(seen.reduce((q, v) => Math.max(q, far(l, v)), 0), [...dots(l, 1)].reduce((q, v) => Math.max(q, far(low, back(f, v)) / k), 0));
      };
      const best = LETTERS.reduce((a, c) => ((v) => (v < a.v ? { c, v } : a))(miss(c)), { c: '', v: Infinity });
      if (best.c !== f.c) return false;
    }
    while (said.length <= f.spot) said.push('');
    said[f.spot] += ' '.repeat(f.lead) + f.c;
    count++;
    own = [];
    return true;
  };
  for (const { e, z0, z1, line } of cutsIn(b, m, arcs)) {
    if (++n % 256 === 0) yield;
    const z = Math.min(z0, z1);
    if (z > cut.top - tol / 10) continue;
    const flat = lengthOf(e) > tol / 100;
    // 옆으로 가며 내려가는 일은 없다
    if (flat && Math.abs(z0 - z1) > tol / 10) return { fault: 'letter', line };
    while (!now.done && !fits(now.value, e)) {
      // 이 글자는 다 새겼고 다음 글자로 넘어갔다
      if (!own.length || !close(now.value)) return { fault: 'letter', line };
      now = list.next();
    }
    if (now.done) return { fault: 'letter', line };
    floor = Math.min(floor, z);
    if (flat)
      for (const s of [0.02, 0.35, 0.65, 0.98]) {
        const q = pointAt(e, s);
        const was = own.reduce((v, o) => (o.z < v && distanceTo(o.e, ...(q as [number, number])) < tol ? o.z : v), cut.top);
        step = Math.max(step, was - z);
      }
    own.push({ e, z });
  }
  if (now.done || !own.length || !close(now.value) || !list.next().done) return { fault: 'letter', line: b.from };
  if (Math.abs(floor - want) > near) return { fault: 'deep', line: b.from };
  if (step > p.down + near) return { fault: 'step', line: b.from };
  return { count, floor, step, said };
}
