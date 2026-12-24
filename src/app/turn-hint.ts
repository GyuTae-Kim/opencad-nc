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
 *
 * 그래서 칩을 치우거나 공구를 바꾸려던 멈춤 뒤에 정말로 파먹은 것, 원점을 모르는 다른 좌표계로 이어 깎은 것은 맞는 자리가 없어 말하지 않는다.
 *
 * 뒤집어 맞지 않아도 사실인 것은 말한다: 소재를 아는데 닿지도 않은 토막이 있고 좌표계는 그대로임(idle), 프로그램이 끝난 뒤에 프로그램이 더 있음(next — 견준 답에 들지 않았다).
 *
 * 일의 크기: 대어 보기 한 번, 깎아 보기는 많아야 MOST번과 아무것도 깎지 않은 것 한 번이고 긴 변 CELLS칸의 성긴 격자에서 한다(파먹은 부피는 살핌 점으로 재므로 칸보다 작은 것도 든다). 첫 자리 앞의 이동은 다시 깎지 않는다.
 * 대어 보아 나은 자리가 없으면 깎아 보지 않는다 — 물림이 바뀌지 않은 프로그램은 거의 모두 그렇다.
 */
import { BREAK_STOP } from '../model';
import { FIT } from '../sim/seat-fit';
import type { ShapeInput, ShapeResult } from '../sim/shape';
import type { NcPayload } from './protocol';
import type { How } from './seats';
import { splitRows, type SplitRow } from './split';

/** 놓은 자리를 모를 때: X축을 축으로 뒤집어 앞쪽과 같은 좌표에 */
const PLAIN: How = { turn: 0, at: [['lead', 0], ['lead', 0], ['lead', 1]] };
export interface TurnHint {
  why: 'seen' | 'idle' | 'fits' | 'next';
  /** 나눌 자리(지나는 차례) */
  at: SplitRow[];
  how: How;
}
/** 깎아 볼 것과, 뒤집은 물림을 놓은 자리를 알아보는 글 */
export interface Trial {
  input: ShapeInput;
  seat: string;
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
  /** 자리들에서 토막 내, 뒤집은 부품이 놓였을 만한 데에 대어 볼 것과 그 놓는 법들 */
  seats(at: SplitRow[]): { input: ShapeInput; hows: How[] } | null;
  /** 자리들에서 나눠, 첫 자리 뒤의 물림들만 깎아 볼 것 */
  plan(at: SplitRow[], how: How): Trial | null;
}

const sum = (list: readonly number[]): number => list.reduce((n, v) => n + v, 0);
/** 아래쪽 면에 남은 살 */
const lowLeft = (r: ShapeResult): number => sum(r.places.map((p) => (p.more && p.side === 1 ? p.volume : 0)));
/** 뒤집은 물림이 걷어 낼 수 있는 남은 살: 아래쪽과 뚫을 곳, 둘레의 틀 */
const allLeft = (r: ShapeResult): number => sum(r.places.map((p) => (p.more && p.side ? p.volume : 0))) + r.rest + (r.held ?? 0);

/** 견준 답(flat)에서 물림이 바뀐 자리를 찾는다. 대어 보거나 깎아 볼 것을 하나씩 주고 그 답을 받는다 */
export function* seekTurns(nc: NcPayload, flat: ShapeResult, { optional, air, given, seats, plan }: Ask): Generator<ShapeInput, TurnHint | null, ShapeResult> {
  const rows = splitRows(nc);
  const at = rows.filter((r) => r.move >= 0);
  const { wcs, count } = nc.moves;
  const others = (r: SplitRow): boolean => wcs[r.last] !== wcs[r.first] && wcs[r.last] !== 255 && wcs[r.first] !== 255;
  const price = at.map((r, k) => TURN * (others(r) ? (r.kind === BREAK_STOP ? 0.5 : 1) : optional(r) ? Infinity : 1) * (1 - (1e-3 * k) / at.length));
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
    const share = (i: number, k: number, q: 1 | 2 | 3 | 4): number => {
      const o = (i * parts + k) * FIT;
      return fits![o] ? fits![o + q]! / fits![o]! : 0;
    };
    const off = (i: number, k: number): number => share(i, k, 1) + BITE * share(i, k, 3);
    /** 위에서 깎으면 깎아 낼 것이 없는 토막. 어림한 소재는 가장 높은 절삭까지라 윗면을 고르는 토막도 깎아 내는 것이 없다 */
    const lost = all.map((k) => far[k]! || (k > 0 && given && !!flat.idle?.[k]));
    const up = all.map((k) => off(0, k) + (lost[k] ? IDLE : 0));
    const none = sum(up);
    const list = ask.hows
      .flatMap((how, i) => {
        const { cost, cuts, low } = turnsOf(up, all.map((k) => off(i + 1, k)), price);
        if (!cuts.length) return [];
        const drop = drops![i + 1 - ask.input.seats!.to.length];
        // 내려 볼 만큼을 찾지 못한 자리와, 뒤집은 토막이 부품에 맞지 않는 자리는 뺀다
        if (drop === 0 || sum(low.map((k) => share(i + 1, k, 1))) >= LOOSE * low.length || sum(low.map((k) => share(i + 1, k, 4))) < (drop ? NEAR_DROP : NEAR) * low.length) return [];
        const rare = drop || how.at.filter(([, p]) => p === 0.5).length === 1;
        return [{ how: drop ? { ...how, drop } : how, cuts, cost: cost + (rare ? RARE : 0) }];
      })
      .filter((x) => x.cost < none - GAIN)
      // 내려야 맞는 자리는 다른 자리가 하나도 맞지 않을 때만 본다: 너무 깊이 깎은 것을 부품이 낮게 놓인 것으로 읽지 않게
      .sort((a, b) => (a.how.drop ? 1 : 0) - (b.how.drop ? 1 : 0) || a.cost - b.cost);
    /** rest = 파먹은 부피와 아래쪽 면에 남은 살의 합(둘레의 틀은 앞쪽이 덜 깎은 것이 섞여 견주지 않는다) */
    let found: { rest: number; sure: boolean; hint: TurnHint } | null = null;
    /** 뒤집은 물림이 하나도 깎지 않았을 때의 답 */
    let bare: ShapeResult | null = null;
    const known = new Set<string>();
    for (const { how, cost, cuts } of list) {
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
      found = { rest, sure: r.less < SURE * whole, hint: { why: was && r.less < LEAST * was ? 'seen' : after.every((k) => lost[k]) ? 'idle' : 'fits', at: cuts.map((c) => at[c]!), how } };
    }
    if (found) return found.hint;
  }
  const k = far.indexOf(true) - 1;
  if (k >= 0 && given && !others(at[k]!) && !optional(at[k]!)) return { why: 'idle', at: [at[k]!], how: PLAIN };
  const next = rows.find((r) => r.move < 0);
  return next ? { why: 'next', at: [next], how: PLAIN } : null;
}
