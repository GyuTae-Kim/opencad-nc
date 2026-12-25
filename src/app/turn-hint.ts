/**
 * 601차: 나누지 않고 견준 답에서, 물림이 바뀐 것으로 보이는 자리를 찾는다(순수 셈 — 화면은 target-ui.ts).
 *
 * 한 파일에 이어 적은 물림을 모르고 견주면 뒤집은 뒤의 이동도 위에서 깎은 것이 되어 파먹은 곳이 크게 나온다. 뒤집었다는 말도, 뒤집은 부품이 어디에 놓였는지도 글에 없으므로 둘을 함께 찾는다.
 *
 * 602차: 멈춤과 좌표계가 바뀌는 자리(split.ts splitRows)로 이동을 토막 내고, 부품이 놓였을 만한 자리들(seats.ts)에 토막들을 한꺼번에 대어 본다(sim/seat-fit.ts). 깎지 않으므로 자리가 수백이어도 이동은 한 번만 훑는다.
 * 토막마다 위에서 깎은 것으로 본 어긋남과 그 자리에서 뒤집어 깎은 것으로 본 어긋남 가운데 작은 쪽을 고르되 쪽을 바꿀 때마다 값을 치르는 길(turnsOf)이 물림의 짐작이다.
 *
 * | 자리 | 쪽을 바꾸는 값(price) |
 * |---|---|
 * | 멈추고 좌표계도 바뀜 | 0.5 |
 * | 멈춤 · 좌표계만 바뀜 · 차례로 이은 다음 프로그램 | 1 |
 * | 건너뛸 수 있는 멈춤(M1) | 바꾸지 않는다 — 공구마다 적는 것이고, 건너뛰면 안 되는 일에는 쓰지 않는다(좌표계도 바뀌면 위와 같다) |
 *
 * 값이 같으면 가장 늦은 자리다: 파먹기 바로 앞에서 멈춘 것이 뒤집은 자리다. 어긋남이 가장 작은 것부터 MOST까지 실제로 깎아 보고, 맞을 때만 말한다.
 *
 * | 깎아 본 것 | 말하는 것(why) |
 * |---|---|
 * | 나눈 뒤쪽이 파먹은 부피가 나누기 전의 LEAST 아래로 줄어듦 | seen |
 * | 위에서 깎으면 뒤쪽 토막이 모두 깎아 낼 것이 없음(부품 밖을 지나거나, 이미 깎인 데를 다시 지남) | idle |
 * | 그 밖에 뒤집어야 날이 목표 모양에 닿아 지나감(위에서 깎으면 남은 살 위를 떠서 지나간다) | fits |
 * | 뒤집어도 걷어 내는 살이 거의 없거나, 걷어 내는 살의 LEAST 넘게 파먹음 | 그 자리는 아니다 |
 * | 파먹지 않았고 위에서 깎아도 날이 목표 모양에 닿아 지나감 | 바르게 깎은 것이다 |
 * | 604차: 뒤쪽 토막이 벽만 따라가 어느 높이로 놓아도 맞음(외곽이나 구멍을 두 쪽에서 반씩) | halves(아래) |
 *
 * 604차: 외곽을 두 쪽에서 반씩 깎는 프로그램의 뒤쪽은 위에서 깎아도, 뒤집어도 똑같이 벽을 따라간다. 가르는 것은 다 깎고 남은 살이다. 뒤집은 것이면 두 쪽의 홈이 만나 부품이 떨어지고(DONE), 위에서 깎으면 앞쪽이 이미 지나간 데를 다시 지나 걷어 내는 것이 거의 없다(AGAIN).
 * 위에서 한 겹 더 내려간 것이면 위에서 깎을 때 걷어 내는 것이 많고, 벽을 다듬은 것이면 뒤집었을 때 위쪽 벽에 그 살이 남으므로 말하지 않는다(앞쪽이 두께의 8할 넘게 내려갔으면 남는 것이 적어 가리지 못한다). 앞쪽과 똑같은 외곽을 같은 깊이로 한 번 더 도는 프로그램은 뒤집어 깎는 것과 글이 같아 가릴 수 없다.
 *
 * 604차: 위에서도 뒤집어서도 맞지 않는 토막이 남으면 부품을 옆으로 세운 자리들(seats.ts sideSeatsOf)에도 대어 본다(standing). 토막마다 위 · 뒤집은 자리 몇 · 옆으로 세운 자리 몇 가운데 하나를 고르는 길(waysOf)을 어긋남이 작은 것부터 MOST까지 깎아 보고,
 * 파먹는 것이 없어지거나 크게 줄 때만 말한다(TurnHint.to). 평평한 옆면을 얕게 스치는 길은 어느 옆면에나 맞아 보이므로 날이 면에 닿는 토막(TOUCHES)만 옆으로 세운 것으로 본다.
 *
 * 그래서 칩을 치우거나 공구를 바꾸려던 멈춤 뒤에 정말로 파먹은 것, 원점을 모르는 다른 좌표계로 이어 깎은 것은 맞는 자리가 없어 말하지 않는다.
 *
 * 뒤집어 맞지 않아도 사실인 것은 말한다: 소재를 아는데 닿지도 않은 토막이 있고 좌표계는 그대로임(idle), 프로그램이 끝난 뒤에 프로그램이 더 있음(next — 견준 답에 들지 않았다).
 *
 * 일의 크기(604차: 옆까지 대어 보면 한 번씩 더, 아무것도 깎지 않은 것은 위로 올 면의 짝마다 한 번): 대어 보기 한 번, 깎아 보기는 많아야 MOST번과 아무것도 깎지 않은 것 한 번이고 긴 변 CELLS칸의 성긴 격자에서 한다(파먹은 부피는 살핌 점으로 재므로 칸보다 작은 것도 든다). 첫 자리 앞의 이동은 다시 깎지 않는다.
 * 대어 보아 나은 자리가 없으면 깎아 보지 않는다 — 물림이 바뀌지 않은 프로그램은 거의 모두 그렇다.
 */
import { BREAK_STOP } from '../model';
import { FIT } from '../sim/seat-fit';
import type { ShapeInput, ShapeResult } from '../sim/shape';
import type { NcPayload } from './protocol';
import type { How } from './seats';
import type { LeadSeat, Setup } from './setups';
import type { ShapeDoc } from './shape-setup';
import { splitRows, type SplitRow } from './split';

/** 놓은 자리를 모를 때: X축을 축으로 뒤집어 앞쪽과 같은 좌표에 */
const PLAIN: How = { turn: 0, at: [['lead', 0], ['lead', 0], ['lead', 1]] };
export interface TurnHint {
  why: 'seen' | 'idle' | 'fits' | 'halves' | 'next';
  /** 나눌 자리(지나는 차례) */
  at: SplitRow[];
  how: How;
  /** 604차: 깎아 본 그대로의 물림들과, 그때 그 파일에 놓은 자리(더한 물림이 있는 화면은 이것을 그대로 끼워 넣는다) */
  cut?: Pick<Trial, 'turns' | 'first' | 'on'>;
  /** 604차: 옆으로 세운 물림이 있으면 자리마다 그 뒤를 놓는 법(null = 처음과 같은 쪽) */
  to?: (How | null)[];
  /** 604차: 그 자리가 든 더한 파일(없으면 연 문서) */
  from?: Setup | null;
}
/** 깎아 볼 것과, 뒤집은 물림을 놓은 자리를 알아보는 글 */
export interface Trial {
  input: ShapeInput;
  /** 604차: 첫 자리 앞까지 넣은 것(누르면 나오는 답과 같은 셈) */
  whole: ShapeInput;
  /** 604차: 뒤의 물림이 목표 모양의 반대쪽 면까지 꿰뚫어 깎는다 */
  through: boolean;
  seat: string;
  /** 나눈 물림들(null = 첫 토막 first)과 첫 토막에 목표 모양을 놓은 자리 */
  turns: readonly (Setup | null)[];
  first: ShapeDoc;
  on: LeadSeat;
}

/** 대어 보고 깎아 보는 격자의 긴 변 */
export const CELLS = 128;
/** 깎아 볼 자리의 수 */
const MOST = 4;
/** 나눈 뒤에 남은 파먹은 부피가 이만큼 아래면 바르게 놓은 것으로 본다 */
const SURE = 0.02;
/** 나눈 뒤에 남은 파먹은 부피가 나누기 전의(파먹지 않았으면 걷어 낸 살의) 이만큼 아래면 물림이 바뀐 것으로 본다 */
const LEAST = 0.3;
/** 쪽을 한 번 바꾸는 값(어긋남: 1 = 토막 하나가 온통 어긋남) */
const TURN = 0.05;
/** 위에서 깎으면 깎아 낼 것이 없는 토막에 더하는 값 */
const IDLE = 0.25;
/** 온통 파고드는 토막에 더하는 값 */
const BITE = 0.2;
/** 나누지 않은 것보다 어긋남이 이만큼은 줄어야 깎아 본다 */
const GAIN = 0.01;
/** 어긋남이 가장 작은 것에서 이만큼 안이면 어느 것이 맞는지 깎아 보고 안다. 아직 바르게 놓은 것이 없으면 네 배까지 본다 */
const TIE = 0.05;
/** 뒤집은 토막들의 어긋남이 고르게 이만큼 넘으면 그 자리가 아니다(부품이 없는 데를 지나는 길이 0.5다) */
const LOOSE = 0.35;
/** 뒤집은 토막들의 길이 고르게 이만큼도 목표 모양에 거의 닿지 않으면 그 자리가 아니다: 바르게 놓인 것은 깊이나 옆이 조금 틀렸어도 거의 모두 이보다 많이 닿는다. 가장 많이 닿을 만큼 내린 자리는 그만큼 더 닿아야 한다 */
const NEAR = 0.4;
const NEAR_DROP = 0.5;
/** 변의 가운데가 원점이거나 모르는 소재만큼 내린 자리에 더하는 값 */
const RARE = 0.03;
/** 위에서 깎은 토막의 길이 이만큼 목표 모양에 닿아 지나가면 바르게 깎은 것으로 본다 */
const RIGHT = 0.2;
/** 604차: 옆으로 세운 토막이나 건너뛸 수 있는 멈춤 뒤의 토막은 길이 적어도 이만큼은 면에 닿아야 한다. 평평한 바깥 면을 얕게 파고드는 것은 어느 옆면에나 비슷하게 맞는다 */
const TOUCHES = 0.1;
/** 604차: 옆으로 세우면 어긋남이 위에서 깎은 것으로 볼 때의 이만큼 아래여야 한다. 자리가 네 배라 우연히 조금 나은 것이 있다 */
const CLEARLY = 0.5;
/** 604차: 위에서도 뒤집어서도 어긋남이 이보다 큰 토막이 있으면 옆으로 세운 자리에 대어 본다 */
const POOR = 0.15;
/** 604차: 옆으로 세운 것이 든 놓는 법을 지어 보는 수 */
const WAYS = 24;
/** 604차: 걷어 낸 살의 이만큼은 더 걷어 내야 나은 자리다(흩은 점으로 잰 부피의 오차보다 크게) */
const CLOSER = 0.003;
/** 604차: 토막의 길이 이만큼 벽만 따라가고 목표 모양에 닿거나 파고드는 것이 STRAY 아래면, 어느 높이로 놓아도 맞는 토막이다(외곽의 모서리를 돌 때와 들어가는 길은 벽에서 떨어진다) */
const WALLS = 0.6;
const STRAY = 0.05;
/** 604차: 벽만 따라가는 뒤쪽을 뒤집어 깎은 뒤에 남은 살이 뒤집지 않은 것의 이만큼 아래면 다 깎은 것이고, 위에서 깎아 걷어 낸 살이 뒤집어 걷어 낸 것의 이만큼 아래면 다시 지나간 것이다 */
const DONE = 0.002;
const AGAIN = 0.2;

/** 토막마다의 쪽(첫 토막은 위)을 고른 값과, 쪽이 바뀌는 자리, 아래로 고른 토막들 */
function turnsOf(up: readonly number[], down: readonly number[], price: readonly number[]): { cost: number; cuts: number[]; low: number[] } {
  /** 토막 k까지의 값(위 · 아래)과, 그 쪽으로 온 앞 토막의 쪽 */
  let cost = [up[0]!, Infinity];
  const came: [number, number][] = [[0, 1]];
  for (let k = 1; k < up.length; k++) {
    const p = price[k - 1]!;
    const from = [cost[1]! + p < cost[0]! ? 1 : 0, cost[0]! + p < cost[1]! ? 0 : 1] as [number, number];
    came.push(from);
    cost = [cost[from[0]]! + (from[0] ? p : 0) + up[k]!, cost[from[1]]! + (from[1] ? 0 : p) + down[k]!];
  }
  const [cuts, low]: [number[], number[]] = [[], []];
  for (let k = up.length - 1, side = cost[1]! < cost[0]! ? 1 : 0; k > 0; k--) {
    if (side) low.push(k);
    const was = came[k]![side]!;
    if (was !== side) cuts.unshift(k - 1);
    side = was;
  }
  return { cost: Math.min(cost[0]!, cost[1]!), cuts, low };
}

interface Ask {
  /** 건너뛸 수 있는 멈춤인가 */
  optional(r: SplitRow): boolean;
  /** 이동 from부터 to 앞까지가 소재에 닿지 않나. given = 소재를 안다(모르면 목표 모양의 둘레로 본 것이다) */
  air(from: number, to: number): boolean;
  given: boolean;
  /** 604차: 더한 파일이다 — 놓은 자리를 사용자가 아직 맞추지 않았을 수 있어, 첫 토막이 맞게 놓였을 때만 말한다 */
  added?: boolean;
  /** 자리들에서 토막 내, 뒤집은 부품이 놓였을 만한 데에 대어 볼 것과 그 놓는 법들 */
  seats(at: SplitRow[]): { input: ShapeInput; hows: How[] } | null;
  /** 자리들에서 나눠, 첫 자리 뒤의 물림들만 깎아 볼 것 */
  plan(at: SplitRow[], how: How, to?: (How | null)[]): Trial | null;
  /** 604차: seats와 같되 부품을 옆으로 세운 자리들 */
  sides(at: SplitRow[]): { input: ShapeInput; hows: How[] } | null;
}

const sum = (list: readonly number[]): number => list.reduce((n, v) => n + v, 0);
/** 아래쪽 면(604차: 와 옆면)에 남은 살 */
const lowLeft = (r: ShapeResult): number => sum(r.places.map((p) => (p.more && (p.side === 1 || p.across !== undefined) ? p.volume : 0)));
/** 뒤집은 물림이 걷어 낼 수 있는 남은 살: 아래쪽과 뚫을 곳, 둘레의 틀 */
const allLeft = (r: ShapeResult): number => sum(r.places.map((p) => (p.more && (p.side || p.across !== undefined) ? p.volume : 0))) + r.rest + (r.held ?? 0);

/** 604차: 부품에 아직 붙어 있는 남은 살(목표 모양의 아랫면 밑에 남은 것은 빼고) */
const stuck = (r: ShapeResult): number => sum(r.places.map((p) => (p.more && p.side !== 1 ? p.volume : 0))) + (r.held ?? 0);

/** 604차: 토막마다의 쪽을 고른다. costs = 쪽마다 토막마다의 어긋남(첫 쪽이 위이고 첫 토막은 늘 위) */
function waysOf(costs: readonly (readonly number[])[], price: readonly number[]): { cost: number; way: number[] } {
  let cost = costs.map((c, w) => (w ? Infinity : c[0]!));
  const came: number[][] = [];
  for (let k = 1; k <= price.length; k++) {
    const best = cost.indexOf(cost.reduce((a, b) => Math.min(a, b)));
    const from = cost.map((v, w) => (cost[best]! + price[k - 1]! < v ? best : w));
    came.push(from);
    cost = from.map((f, w) => cost[f]! + (f === w ? 0 : price[k - 1]!) + costs[w]![k]!);
  }
  let at = cost.indexOf(cost.reduce((a, b) => Math.min(a, b)));
  const out = { cost: cost[at]!, way: [at] };
  for (let k = came.length - 1; k >= 0; k--) out.way.unshift((at = came[k]![at]!));
  return out;
}

interface Standing {
  /** 옆으로 세운 자리들에 대어 본 것 */
  more: { hows: How[] };
  fits: Float64Array;
  /** 위와 아래로 풀리지 않는 토막들 */
  odd: readonly number[];
  parts: number;
  /** 위에서 깎은 것으로 본 어긋남과 그 합 */
  up: readonly number[];
  none: number;
  price: readonly number[];
  at: readonly SplitRow[];
  /** 토막마다 위에서 깎아 파먹은 부피 */
  bit: readonly number[];
  /** 뒤집은 자리마다 토막마다의 어긋남 */
  downs: readonly { how: How; cost: number[] }[];
  plan: Ask['plan'];
}
/** 604차: 옆으로 세운 물림이 든 놓는 법을 어긋남이 작은 것부터 MOST까지 깎아 보고 가장 나은 것 */
function* standing({ more, fits, odd, parts, up, none, price, at, bit, downs, plan }: Standing): Generator<ShapeInput, { less: number; whole: number; cost: number; hint: TurnHint } | null, ShapeResult> {
  const all = up.map((_, k) => k);
  const get = (j: number, k: number, q: number): number => ((o) => (fits[o] ? fits[o + q]! / fits[o]! : 0))(((j + 1) * parts + k) * FIT);
  /** 맞는 것들 가운데 가장 나은 m개의 번호 */
  const best = (n: number, m: number, cost: (i: number) => number): number[] => [...Array(n).keys()].filter((i) => cost(i) < LOOSE).sort((a, b) => cost(a) - cost(b) || a - b).slice(0, m);
  const low = [...new Set(all.slice(1).flatMap((k) => best(downs.length, 2, (i) => downs[i]!.cost[k]!)))].map((i) => downs[i]!);
  /** 벽만 따라가거나 얕게 파고들기만 하는 것은 아무 옆면에나 맞으므로 뺀다 */
  const cost = (j: number, k: number): number => {
    const v = get(j, k, 1) + BITE * get(j, k, 3);
    return get(j, k, 4) >= NEAR && get(j, k, 2) > TOUCHES && v < up[k]! * CLEARLY ? v + RARE : 1;
  };
  const side = [...new Set(odd.flatMap((k) => best(more.hows.length, 6, (j) => cost(j, k))))].map((j) => ({ how: more.hows[j]!, cost: all.map((k) => cost(j, k)) }));
  interface Way {
    cost: number;
    cuts: number[];
    to: (How | null)[];
    /** 쓸 수 있는 자리들(위는 빼고)과, 위에서 깎은 것이 아닌 토막들 */
    left: Standing['downs'];
    not: readonly number[];
  }
  const list: Way[] = [];
  const made = new Set<string>();
  /** 그 자리들만으로 가장 나은 길을 목록에 */
  const add = (left: Way['left'], not: Way['not']): void => {
    const key = `${left.map((x) => pool.indexOf(x)).join()} ${not.join()}`;
    if (made.has(key) || made.size === WAYS) return;
    made.add(key);
    const states: { how: How | null; cost: readonly number[] }[] = [{ how: null, cost: up.map((v, k) => (not.includes(k) ? 1 : v)) }, ...left];
    const { cost, way } = waysOf(states.map((x) => x.cost), price);
    const cuts = way.flatMap((w, k) => (k && w !== way[k - 1] ? [k - 1] : []));
    if (cost < none - GAIN && cuts.length) list.push({ cost, cuts, to: cuts.map((c) => states[way[c + 1]!]!.how), left, not });
  };
  let found: { cuts: string; less: number; rest: number; whole: number; cost: number; hint: TurnHint } | null = null;
  const known = new Set<string>();
  /** 뒤의 물림이 하나도 깎지 않았을 때 남은 살 */
  const empty = new Map<string, number>();
  // 가장 나은 것에서 자리를 하나씩 빼어 다음 것을 짓는다. 옆으로 세운 것이 없는 길은 이미 본 것이다
  const pool = [...low, ...side];
  add(pool, []);
  while (list.length && known.size < MOST) {
    list.sort((a, b) => a.cost - b.cost);
    const { cost, cuts, to, left, not } = list.shift()!;
    for (const x of left) if (to.includes(x.how)) add(left.filter((y) => y !== x), not);
    const trial = to.some((h) => h?.side) ? plan(cuts.map((c) => at[c]!), to.find((h) => h)!, to) : null;
    const key = `${cuts.join()} ${trial?.seat}`;
    if (!trial || known.has(key)) continue;
    known.add(key);
    const input = { ...trial.input, who: [] };
    const r = yield input;
    // 처음과 같은 쪽으로 본 토막이 아직 파먹으면 그 토막도 다른 자리에서
    const bites = new Set(r.places.flatMap((p) => (!p.more && p.by && to[p.by[0]] === null ? [p.by[0]] : [])));
    if (bites.size) add(left, [...new Set([...not, ...all.filter((k) => bites.has(cuts.filter((c) => c < k).length - 1))])]);
    const was = sum(bit.filter((_, k) => k > cuts[0]!));
    if (was && !(r.less < LEAST * was)) continue;
    // 아무것도 깎지 않은 것은 옮긴 거리와 상관없으니, 물림들의 위로 올 면과 날이 같으면 다시 셈하지 않는다
    const bare = JSON.stringify({ ...input, sides: input.sides.map(({ moves: _, ...s }) => s) });
    if (!empty.has(bare)) empty.set(bare, allLeft(yield { ...input, sides: input.sides.map((s) => ({ ...s, moves: { ...s.moves, count: 0 } })) }));
    const done = empty.get(bare)! - allLeft(r);
    const whole = was || done;
    if (!(done > was * SURE) || !(r.less < LEAST * whole)) continue;
    // 뒤의 물림만 깎은 것이라 첫 토막이 깎을 살도 남아 있다. 나눈 자리가 같은 것끼리만 견줄 수 있다
    const rest = r.less + r.more + (r.held ?? 0);
    /** 첫 토막에 남겨 둔 것들이 파먹은 것까지 */
    const less = r.less + sum(bit.filter((_, k) => k > 0 && k <= cuts[0]!));
    if (found && !(found.cuts === cuts.join() ? rest < found.rest - CLOSER * done : less < found.less / 2)) continue;
    found = { cuts: cuts.join(), less, rest, whole, cost, hint: { why: was ? 'seen' : 'fits', at: cuts.map((c) => at[c]!), how: to.find((h) => h?.side)!, to, cut: trial } };
  }
  return found;
}

/** 자리에서 좌표계가 바뀌나 */
const others = ({ moves: { wcs } }: NcPayload, r: SplitRow): boolean => wcs[r.last] !== wcs[r.first] && wcs[r.last] !== 255 && wcs[r.first] !== 255;
/** 자리마다 쪽을 바꾸는 값(머리의 표). 모두 무한대면 물림이 바뀔 수 있는 자리가 없다 */
export const pricesOf = (nc: NcPayload, at: readonly SplitRow[], optional: Ask['optional']): number[] =>
  at.map((r, k) => TURN * (others(nc, r) ? (r.kind === BREAK_STOP ? 0.5 : 1) : optional(r) ? Infinity : 1) * (1 - (1e-3 * k) / at.length));

/** 견준 답(flat)에서 물림이 바뀐 자리를 찾는다. 대어 보거나 깎아 볼 것을 하나씩 주고 그 답을 받는다 */
export function* seekTurns(nc: NcPayload, flat: ShapeResult, { optional, air, given, added, seats, sides, plan }: Ask): Generator<ShapeInput, TurnHint | null, ShapeResult> {
  const rows = splitRows(nc);
  const at = rows.filter((r) => r.move >= 0);
  const { count } = nc.moves;
  const price = pricesOf(nc, at, optional);
  /** 토막마다: 소재에 닿지도 않나 */
  const far = [false, ...at.map((r, k) => air(r.move, at[k + 1]?.move ?? count))];
  const ask = price.some((p) => p < Infinity) ? seats(at) : null;
  if (ask) {
    const { fits, drops } = yield ask.input;
    const parts = at.length + 1;
    const all = far.map((_, k) => k);
    /** 위에서 깎아 파먹은 부피 */
    const bit = all.map(() => 0);
    for (const p of flat.places) if (!p.more && p.since) bit[at.filter((r) => r.move <= p.since![1]).length]! += p.volume;
    /** 자리 i(0 = 위에서)에서 토막 k의 어긋남 · 닿은 길 · 파고든 길의 몫 */
    const share = (i: number, k: number, q: 1 | 2 | 3 | 4 | 5): number => {
      const o = (i * parts + k) * FIT;
      return fits![o] ? fits![o + q]! / fits![o]! : 0;
    };
    const off = (i: number, k: number): number => share(i, k, 1) + BITE * share(i, k, 3);
    /** 위에서 깎으면 깎아 낼 것이 없는 토막. 어림한 소재는 가장 높은 절삭까지라 윗면을 고르는 토막도 깎아 내는 것이 없다 */
    const lost = all.map((k) => far[k]! || (k > 0 && given && !!flat.idle?.[k]));
    const up = all.map((k) => off(0, k) + (lost[k] ? IDLE : 0));
    const none = sum(up);
    if (added && !(off(0, 0) < LOOSE && share(0, 0, 4) > NEAR)) return null;
    const list = ask.hows
      .flatMap((how, i) => {
        const { cost, cuts, low } = turnsOf(up, all.map((k) => off(i + 1, k)), price);
        if (!cuts.length) return [];
        const drop = drops![i + 1 - ask.input.seats!.to.length];
        // 내려 볼 만큼을 찾지 못한 자리와, 뒤집은 토막이 부품에 맞지 않는 자리는 뺀다
        if (drop === 0 || sum(low.map((k) => share(i + 1, k, 1))) >= LOOSE * low.length || sum(low.map((k) => share(i + 1, k, 4))) < (drop ? NEAR_DROP : NEAR) * low.length) return [];
        // 604차: 건너뛸 수 있는 멈춤이면 좌표계가 바뀌었어도 날이 면에 닿아야 한다(벽만 따라가거나 얕게 파고드는 것은 우연히도 맞는다)
        if (cuts.some((c) => optional(at[c]!) && low.includes(c + 1) && !(share(i + 1, c + 1, 2) > TOUCHES))) return [];
        const rare = drop || how.at.filter(([, p]) => p === 0.5).length === 1;
        /** 604차: 이렇게 보아도 맞지 않는 토막이 남나 */
        const rough = all.some((k) => k > 0 && off(low.includes(k) ? i + 1 : 0, k) >= LOOSE);
        return [{ how: drop ? { ...how, drop } : how, cuts, rough, cost: cost + (rare ? RARE : 0) }];
      })
      .filter((x) => x.cost < none - GAIN)
      // 내려야 맞는 자리는 다른 자리가 하나도 맞지 않을 때만 본다: 너무 깊이 깎은 것을 부품이 낮게 놓인 것으로 읽지 않게
      .sort((a, b) => (a.how.drop ? 1 : 0) - (b.how.drop ? 1 : 0) || a.cost - b.cost);
    /** 604차: 자리 i(0 = 위에서)에서 토막 k가 벽만 따라가나 */
    const along = (i: number, k: number): boolean => share(i, k, 5) > WALLS && share(i, k, 2) < STRAY && share(i, k, 3) < STRAY;
    /** rest = 파먹은 부피와 아래쪽 면에 남은 살의 합(둘레의 틀은 앞쪽이 덜 깎은 것이 섞여 견주지 않는다) */
    let found: { rest: number; less: number; cost: number; rough: boolean; sure: boolean; hint: TurnHint } | null = null;
    /** 뒤집은 물림이 하나도 깎지 않았을 때의 답 */
    let bare: ShapeResult | null = null;
    const known = new Set<string>();
    for (const { how, cost, cuts, rough } of list) {
      if (known.size === MOST || (found && how.drop)) break;
      const least = list.find((x) => !x.how.drop === !how.drop)!.cost;
      if (cost > least + (found?.sure ? TIE : 4 * TIE)) continue;
      const trial = plan(cuts.map((c) => at[c]!), how);
      const key = trial && `${cuts.join()} ${trial.seat}`;
      if (!trial || known.has(key!)) continue;
      known.add(key!);
      const { input } = trial;
      bare ??= yield { ...input, sides: input.sides.map((s) => ({ ...s, moves: { ...s.moves, count: 0 } })) };
      const r = yield input;
      const after = all.filter((k) => k > cuts[0]!);
      const was = sum(after.map((k) => bit[k]!));
      /** 뒤집은 물림이 걷어 낸 살 */
      const done = allLeft(bare) - allLeft(r);
      const whole = was ? Math.max(was, lowLeft(bare) - lowLeft(r)) : done;
      const right = !was && !after.some((k) => lost[k]) && sum(after.map((k) => share(0, k, 2))) > RIGHT * after.length;
      if (right || !(done > was * SURE) || !(r.less < LEAST * whole) || (was && r.less > was)) continue;
      const rest = r.less + lowLeft(r);
      if (found && !(rest < found.rest * 0.99)) continue;
      found = { rest, less: r.less, cost, rough, sure: r.less < SURE * whole, hint: { why: was && r.less < LEAST * was ? 'seen' : after.every((k) => lost[k]) ? 'idle' : 'fits', at: cuts.map((c) => at[c]!), how, cut: trial } };
    }
    // 604차: 뒤의 토막이 모두 벽만 따라가는 자리(늦은 것부터 — 앞쪽의 외곽도 벽만 따라간다)
    let last = at.length;
    while (last > 0 && along(0, last)) last--;
    const clear = !!found && at.indexOf(found.hint.at[0]!) < last;
    if (!clear && stuck(flat) > 0 && !bit.some((v, k) => k > last && v))
      for (let c = at.length - 1; c >= last; c--) {
        if (price[c] === Infinity) continue;
        const tried = new Set<string>();
        /** 첫 자리 앞만 깎은 것과 모두 위에서 깎은 것 */
        let base: [ShapeResult, ShapeResult] | null = null;
        const seats = ask.hows.flatMap((how, i) => (i + 1 < ask.input.seats!.to.length && all.every((k) => k <= c || along(i + 1, k)) ? [{ how, off: sum(all.map((k) => (k > c ? share(i + 1, k, 1) : 0))) }] : []));
        for (const { how } of seats.sort((a, b) => a.off - b.off)) {
          if (tried.size === MOST) break;
          const trial = plan([at[c]!], how);
          // 반대쪽 면까지 꿰뚫는 것은 앞쪽이 깎은 것과 만난 것이 아니라 혼자 다 깎은 것이다
          if (!trial || trial.through || tried.has(trial.seat)) continue;
          tried.add(trial.seat);
          const { whole } = trial;
          const only = (first: ShapeInput['sides'][0]): ShapeInput => ({ ...whole, sides: whole.sides.map((s, k) => (k ? { ...s, moves: { ...s.moves, count: 0 } } : first)) });
          base ??= [yield only(whole.sides[0]!), yield only(ask.input.sides[0]!)];
          const [first, both] = base.map(stuck) as [number, number];
          const r = yield whole;
          const done = first - stuck(r);
          // 칸보다 얇게 다듬은 것은 마디에 걸리지 않아 깎아 낸 것이 없다고 나온다(ShapeResult.idle)
          if (found?.hint.why === 'idle' && first - both > DONE * first) found = null;
          // 앞쪽을 깊이 d로 돈 벽을 같은 깊이로 다듬은 것이면, 뒤집었을 때 걷어 낸 살의 (두께 − d) / d가 위쪽 벽에 남는다: d가 두께의 8할 아래면 걸린다
          const clean = Math.max(DONE * 0.05 * both, Math.min(DONE * both, (first - both) / 4));
          if (r.less - base[0].less > SURE * done || stuck(r) > clean || first - both > AGAIN * done) continue;
          return { why: 'halves', at: [at[c]!], how, cut: trial };
        }
      }
    // 604차: 위와 아래로 풀리지 않는 토막이 있으면 부품을 옆으로 세운 자리들에도 대어 본다
    const least = (k: number): number => ask.hows.reduce((v, _, i) => (share(i + 1, k, 4) >= NEAR ? Math.min(v, off(i + 1, k)) : v), off(0, k));
    // 파먹은 곳은 처음 파먹은 토막에만 적히므로, 풀리지 않은 것이 있으면 모든 토막을 본다
    const open = !!found?.rough || (!found?.sure && bit.some((v, k) => k > 0 && v));
    const odd = all.filter((k) => k > 0 && (open || least(k) >= POOR));
    const more = odd.length ? sides(at) : null;
    if (more) {
      const side = yield* standing({ more, fits: (yield more.input).fits!, odd, parts, up, none, price: price.map((p, k) => (optional(at[k]!) ? Infinity : p)), at, bit, downs: ask.hows.map((how, i) => ({ how, cost: all.map((k) => (share(i + 1, k, 4) >= NEAR ? off(i + 1, k) : 1)) })), plan });
      if (side && !(found && (side.less > Math.max(2 * found.less, SURE * side.whole) || side.cost > found.cost - TIE))) return side.hint;
    }
    if (found) return found.hint;
  }
  const k = far.indexOf(true) - 1;
  if (k >= 0 && given && !others(nc, at[k]!) && !optional(at[k]!)) return { why: 'idle', at: [at[k]!], how: PLAIN };
  const next = rows.find((r) => r.move < 0);
  return next ? { why: 'next', at: [next], how: PLAIN } : null;
}
