/**
 * 637차: 넣은 거칠기보다 거친 줄의 F만 낮춘 새 파일(순수 셈 — 글을 쓰고 다시 읽어 견주는 것은 src/feeds.ts, 화면은 src/app/finish-ui.ts).
 *
 * 줄을 나누지 않고 줄 전체의 F를 그 줄에서 가장 거친 자리에 맞춘다. F를 올리는 일은 없다. 뒤의 줄이 낮춘 F를 물려받지 않게 처음 F를 되돌려 적는다.
 * 부프로그램이나 선반 다듬질 사이클(G70)의 윤곽 줄은 여러 번 돌아도 고친다: 그 줄을 도는 차례마다 바라는 F 가운데 가장 작은 것으로. 지은 뒤 다시 읽어 다른 차례의 F가 정한 것과 다르면 내지 않는다.
 * 회전당 이송(G95 · 선반의 G99)은 0.001(인치는 0.0001) 자리에서 버린다.
 *
 * 일의 양: 돈 블록의 수 + 이동 수.
 */
import { freeLines, roundDown, type FeedAsk, type FeedKeep, type FeedPlan } from './feeds';
import { FLAG_MACHINE_EST, FLAG_PER_REV, MOVE_RAPID } from './model';
import { STEP } from './place';
import type { Bites } from './sim/bite';
import type { UnfoldDoc } from './unfold';

interface FinishFeeds {
  plan: FeedPlan;
  /** 이동 하나가 토막 하나(sameButFeed가 이동마다의 F를 견준다) */
  marks: Bites;
  ask: FeedAsk;
  /** 낮춰야 하는데 손대지 않는 이동과 까닭 */
  kept: Map<number, FeedKeep>;
  /** 낮추는 이동의 수 */
  lowered: number;
}

/** 버림한 F. 회전당이면 더 잘게 */
export function feedDown(v: number, rev: boolean, inch: boolean): number {
  if (!rev) return roundDown(v, null, inch);
  const p = inch ? 1e4 : 1e3;
  const r = Math.floor(v * p + 1e-6) / p;
  // 아주 고운 이송은 넷째 자리까지
  return r >= 0.01 / (inch ? 25.4 : 1) ? r : Math.floor(v * 1e4 + 1e-6) / 1e4 || v;
}

/** times = 이동마다 이송을 몇 배로 해야 하나(1보다 작은 것만). subs = 부프로그램과 되풀이하는 줄도, seen = 여러 면에서 깎는 프로그램이면 면을 아는 이동(639차 — 기울인 면의 줄도 고친다) */
export function* planFinish(d: UnfoldDoc, times: ReadonlyMap<number, number>, subs: boolean, seen: Uint8Array | null = null): Generator<void, FinishFeeds> {
  const s = d.steps!;
  const { moves: m } = d;
  const { lines, stepOf, free, whys } = yield* freeLines(d, { seen, rev: true, subs });
  const cuts: number[] = [];
  for (let i = 0; i < m.count; i++) if (m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & FLAG_MACHINE_EST)) cuts.push(i);
  const n = cuts.length;
  const inch = d.units === 'inch';
  const kept: FinishFeeds['kept'] = new Map();
  /** 돈 차례마다 바라는 F */
  const want = new Map<number, number>();
  for (const [i, k] of times) {
    if (!(k < 1)) continue;
    const step = stepOf[i]!;
    const why = whys.get(step);
    if (!free[i] || why) {
      kept.set(i, why ?? 'cycle');
      continue;
    }
    const v = feedDown(m.feed[i]! * k, !!(m.flags[i]! & FLAG_PER_REV), inch);
    want.set(step, Math.min(want.get(step) ?? Infinity, v));
  }
  // 여러 번 도는 줄은 글이 하나다: 가장 작은 것으로
  const byLine = new Map<number, number>();
  for (const [step, v] of want) byLine.set(s.line[step]!, Math.min(byLine.get(s.line[step]!) ?? Infinity, v));
  const nodes: FeedPlan['nodes'] = [];
  const most = new Float32Array(n);
  const limits = new Map<number, { max: null; air: null; min: number }>();
  let lowered = 0;
  for (let p = 0; p < n; ) {
    if (nodes.length % STEP === STEP - 1) yield;
    const i = cuts[p]!;
    const step = stepOf[i]!;
    let q = p + 1;
    while (q < n && stepOf[cuts[q]!] === step) q++;
    const feed = m.feed[i]!;
    const fixed = !free[i];
    const low = fixed ? undefined : byLine.get(s.line[step]!);
    const value = low !== undefined && low < feed ? low : feed;
    if (value < feed) lowered += q - p;
    const tool = m.tool[i]!;
    limits.set(tool, { max: null, air: null, min: Math.min(limits.get(tool)?.min ?? Infinity, value) });
    nodes.push({ a: p, b: q, step, move: i, len: q - p, feed, most: 1, fixed, run: 0, value });
    most.fill(value, p, q);
    p = q;
  }
  const ones = (v: number): Float32Array => new Float32Array(n).fill(v);
  const marks = { count: n, move: Uint32Array.from(cuts), from: ones(0), to: ones(1) } as unknown as Bites;
  return { plan: { nodes, bases: [], lines, kept: new Map(), most }, marks, ask: { over: false, base: 'usual', chip: false, step: 0, lead: 0, limits, guessed: true, skip: new Map(), mm: inch ? 1 / 25.4 : 1 }, kept, lowered };
}
