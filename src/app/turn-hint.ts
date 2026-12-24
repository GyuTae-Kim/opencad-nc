/**
 * 601차: 나누지 않고 견준 답에서, 물림이 바뀐 것으로 보이는 자리를 찾는다(순수 셈 — 화면은 target-ui.ts).
 *
 * 한 파일에 이어 적은 물림을 모르고 견주면 뒤집은 뒤의 이동도 위에서 깎은 것이 되어 파먹은 곳이 크게 나온다. 뒤집었다는 말은 글에 없으므로 그 자리에서 뒤집어 깎아 보고 안다.
 *
 * 멈춤과 좌표계가 바뀌는 자리(split.ts splitRows)로 이동을 토막 내고, 토막마다 위에서 깎으면 파먹는 부피(up)와 아래에서 깎으면 파먹는 부피(down)를 적는다.
 * 파먹는 부피는 토막마다 따로다 — 앞뒤에 무엇을 깎았는지와 상관없다. 토막마다 덜 파먹는 쪽을 고르되 쪽을 바꿀 때마다 값을 치르는 길(turnsOf)이 물림의 짐작이다.
 * 모르는 부피는 0으로 두고 짐작대로 깎아 본 값으로 채우므로, 짐작이 되풀이되면 끝난다.
 *
 * | 자리 | 쪽을 바꾸는 값(price) |
 * |---|---|
 * | 멈추고 좌표계도 바뀜 | 0.3 |
 * | 멈춤 · 좌표계만 바뀜 · 차례로 이은 다음 프로그램 | 1 |
 * | 건너뛸 수 있는 멈춤(M1) | 바꾸지 않는다 — 공구마다 적는 것이고, 건너뛰면 안 되는 일에는 쓰지 않는다(좌표계도 바뀌면 위와 같다) |
 *
 * 값이 같으면 가장 늦은 자리다: 파먹기 바로 앞에서 멈춘 것이 뒤집은 자리다. 뒤집은 물림에서 부품이 어디에 놓였는지도 글에 없으므로 흔한 여덟 가지(HOWS)를 차례로 놓아 본다.
 *
 * | 본 것 | 말하는 것(why) |
 * |---|---|
 * | 나눈 뒤쪽이 파먹은 부피가 나누기 전의 LEAST 아래로 줄어듦 | seen |
 * | 파먹지는 않았지만 깎아 낸 것이 없는 토막이 있고(부품 밖을 지나거나, 이미 깎인 데를 다시 지남), 뒤집어 깎으면 살을 걷어 내며 거의 파먹지 않음 | idle |
 * | 소재를 아는데 닿지도 않은 토막이 있고 좌표계는 그대로임(뒤집어 보아도 맞지 않더라도) | idle |
 * | 프로그램이 끝난 뒤에 프로그램이 더 있음(견준 답에 들지 않았다) | next |
 * | 그 밖: 칩을 치우거나 공구를 바꾸려던 멈춤 뒤에 정말로 파먹은 것, 원점을 모르는 다른 좌표계 | 말하지 않는다 |
 *
 * 일의 크기: 깎아 보기는 많아야 MOST번이고 긴 변 CELLS칸의 성긴 격자에서 한다(파먹은 부피는 살핌 점으로 재므로 칸보다 작은 것도 든다). 첫 자리 앞의 이동은 넣지 않고, 놓는 법마다 처음 파먹은 토막까지만 먼저 깎아
 * 아닌 것을 거르므로, 물림이 바뀐 것이 아니면 그 토막의 이동만 네 번쯤 더 깎는다. 파먹은 곳이 없고 깎아 낸 것이 없는 토막도 없으면 깎아 보지 않는다.
 */
import { BREAK_STOP } from '../model';
import type { ShapeInput, ShapeResult } from '../sim/shape';
import type { NcPayload } from './protocol';
import { splitRows, type SplitRow } from './split';

/** 처음 뒤집은 물림에서 목표 모양을 놓는 법 */
export interface How {
  /** X축을 축으로 뒤집고 위에서 보아 90°씩 더 돌리는 수(2 = Y축을 축으로 뒤집은 것) */
  turn: number;
  /** 소재의 가운데가 아니라 구석(X · Y의 작은 쪽)과 윗면을 연 문서에서와 같은 좌표에 */
  corner: boolean;
  /** 원점의 높이가 부품의 윗면이 아니라 깎지 않은 소재의 윗면이다(소재를 알 때만) */
  raw: boolean;
}
export interface TurnHint {
  why: 'seen' | 'idle' | 'next';
  /** 나눌 자리(지나는 차례) */
  at: SplitRow[];
  how: How;
}
/** 깎아 볼 것과, 셈의 쪽마다 문서에서의 첫 이동, 뒤집은 물림을 놓은 자리를 알아보는 글 */
export interface Trial {
  input: ShapeInput;
  from: number[];
  seat: string;
}

/** 깎아 보는 격자의 긴 변 */
export const CELLS = 128;
const TRIES = 4;
/** 모두 이만큼까지만 깎아 본다 */
const MOST = 12;
/** 나눈 뒤에 남은 파먹은 부피가 이만큼 아래면 다른 놓는 법을 해 보지 않는다 */
const SURE = 0.02;
/** 나눈 뒤에 남은 파먹은 부피가 나누기 전의 이만큼 아래면 물림이 바뀐 것으로 본다 */
const LEAST = 0.3;
/** 쪽을 한 번 바꾸는 값(파먹은 부피의 합의 몫) */
const TURN = 0.02;

/** 토막마다의 쪽(참 = 아래)을 고르고, 쪽이 바뀌는 자리를 돌려준다(첫 토막은 위) */
function turnsOf(up: ArrayLike<number>, down: ArrayLike<number>, price: (k: number) => number): number[] {
  const n = up.length;
  /** 토막 k까지의 값(위 · 아래)과, 그 쪽으로 온 앞 토막의 쪽 */
  let cost = [up[0]!, Infinity];
  const came: [number, number][] = [[0, 1]];
  for (let k = 1; k < n; k++) {
    const p = price(k - 1);
    const from = [cost[1]! + p < cost[0]! ? 1 : 0, cost[0]! + p < cost[1]! ? 0 : 1] as [number, number];
    came.push(from);
    cost = [cost[from[0]]! + (from[0] ? p : 0) + up[k]!, cost[from[1]]! + (from[1] ? 0 : p) + down[k]!];
  }
  const cuts: number[] = [];
  for (let k = n - 1, side = cost[1]! < cost[0]! ? 1 : 0; k > 0; k--) {
    const was = came[k]![side]!;
    if (was !== side) cuts.unshift(k - 1);
    side = was;
  }
  return cuts;
}

/** 차례로 해 볼 놓는 법. 같은 자리가 되는 것이 많아 여덟을 다 깎아 보는 일은 드물다 */
const HOWS: readonly How[] = [false, true].flatMap((raw) => [false, true].flatMap((corner) => [0, 2].map((turn) => ({ turn, corner, raw }))));

interface Ask {
  /** 건너뛸 수 있는 멈춤인가 */
  optional(r: SplitRow): boolean;
  /** 이동 from부터 to 앞까지가 소재에 닿지 않나. given = 소재를 안다(모르면 목표 모양의 둘레로 본 것이다) */
  air(from: number, to: number): boolean;
  given: boolean;
  /** 목표 모양을 담는 상자의 부피 */
  size: number;
  /** 자리들에서 나눠, 첫 자리 뒤의 물림들만 이동 to 앞까지 깎아 볼 것 */
  plan(at: SplitRow[], how: How, to: number): Trial | null;
}

/** 견준 답(flat)에서 물림이 바뀐 자리를 찾는다. 깎아 볼 것을 하나씩 주고 그 답을 받는다 */
export function* seekTurns(nc: NcPayload, flat: ShapeResult, { optional, air, given, size, plan }: Ask): Generator<ShapeInput, TurnHint | null, ShapeResult> {
  const rows = splitRows(nc);
  const at = rows.filter((r) => r.move >= 0);
  const { wcs, count } = nc.moves;
  const others = (r: SplitRow): boolean => wcs[r.last] !== wcs[r.first] && wcs[r.last] !== 255 && wcs[r.first] !== 255;
  const bites = (r: ShapeResult, from: readonly number[]): Float64Array => {
    const out = new Float64Array(at.length + 1);
    for (const p of r.places) if (!p.more && p.since) out[at.filter((x) => x.move <= from[p.since![0]]! + p.since![1]).length]! += p.volume;
    return out;
  };
  const all = bites(flat, [0]);
  const total = all.reduce((n, v) => n + v, 0);
  const far = Uint8Array.from(all, (_, k) => (k && air(at[k - 1]!.move, at[k]?.move ?? count) ? 1 : 0));
  /** 위에서 깎으면 깎아 낼 것이 없는 토막: 다시 물렸을 만하므로 어떤 부피보다 비싸게 친다 */
  const lost = far.map((v, k) => (v || (k && flat.idle?.[k]) ? 1 : 0));
  const whole = lost.includes(1) ? size + total : total;
  const price = (k: number): number => whole * TURN * (others(at[k]!) ? (at[k]!.kind === BREAK_STOP ? 0.3 : 1) : optional(at[k]!) ? Infinity : 1) * (1 - (1e-3 * k) / at.length);
  const bad = all.map((v, k) => v + (lost[k] ? whole : 0));
  const hint = (why: TurnHint['why'], r: SplitRow): TurnHint => ({ why, at: [r], how: HOWS[0]! });
  if (bad.some((v, k) => k && v > 0)) {
    /** 처음 파먹거나 깎아 낸 것이 없는 토막 */
    const first = bad.findIndex((v, k) => k > 0 && v > 0);
    /** 놓는 법이 달라도 같은 자리가 되는 것은 다시 깎지 않는다 */
    const known = new Map<string, ShapeResult>();
    /** 아래쪽에 남은 살 */
    const left = (r: ShapeResult): number => r.places.reduce((n, p) => n + (p.more && p.side === 1 ? p.volume : 0), 0);
    /** 뒤집은 물림이 하나도 깎지 않으면 아래쪽에 남는 살 */
    let bare = NaN;
    /** 놓는 법마다 가장 나은 것 가운데, 파먹은 부피와 남은 살의 합이 가장 작은 것 */
    let found: { off: number; hint: TurnHint } | null = null;
    for (const how of HOWS) {
      const [up, down] = [bad.slice(), new Float64Array(bad.length)];
      let best: { less: number; more: number; cuts: number[]; to: Trial } | null = null;
      const tried = new Set<string>();
      const start = turnsOf(up, down, price)[0]!;
      // 처음 파먹은 토막까지만 먼저 깎아 본다: 뒤집어도 파먹으면 이 놓는 법은 아니다
      let to = at[first]?.move ?? count;
      while (tried.size < TRIES && known.size < MOST) {
        const cuts = turnsOf(up, down, price);
        const key = `${cuts.join()} ${to}`;
        const trial = cuts.length && !tried.has(key) ? plan(cuts.map((c) => at[c]!), how, to) : null;
        if (!trial) break;
        tried.add(key);
        const r = known.get(`${key} ${trial.seat}`) ?? (yield trial.input);
        known.set(`${key} ${trial.seat}`, r);
        bites(r, trial.from).forEach((v, s) => {
          const side = cuts.filter((c) => c < s).length % 2 ? down : up;
          side[s] = Math.max(side[s]!, v);
        });
        if (to < count) {
          if (down[first]! > bad[first]! * LEAST) break;
          to = count;
        } else if (!best || r.less < best.less * 0.99) best = { less: r.less, more: left(r), cuts, to: trial };
      }
      if (!best) continue;
      const { less, more, cuts } = best;
      let base = all.reduce((n, v, k) => n + (k > cuts[0]! ? v : 0), 0);
      if (!base) {
        // 깎아 낸 것이 없던 토막이면 뒤집어 깎았을 때 걷어 내는 살과 견준다
        const { input } = best.to;
        if (Number.isNaN(bare)) bare = left(yield { ...input, sides: input.sides.map((s) => ({ ...s, moves: { ...s.moves, count: 0 } })) });
        base = bare - more;
      }
      const part = base > 0 ? less / base : Infinity;
      if (part < LEAST && (!found || less + more < found.off * 0.99)) found = { off: less + more, hint: { why: total ? 'seen' : 'idle', at: cuts.map((c) => at[c]!), how } };
      // 처음 짐작한 자리에서 뒤집어 파먹은 것이 없어지면 더 보지 않는다. 자리를 미뤄야 없어졌거나 살이 남으면 놓는 법이 틀렸을 수 있다(소재를 모르면 어림한 소재의 여유가 섞여 남은 살로는 모른다)
      if (part < SURE && cuts[0] === start && (!given || more < base * SURE)) break;
    }
    if (found) return found.hint;
    const k = far.indexOf(1) - 1;
    if (k >= 0 && given && !others(at[k]!) && !optional(at[k]!)) return hint('idle', at[k]!);
  }
  const next = rows.find((r) => r.move < 0);
  return next ? hint('next', next) : null;
}
