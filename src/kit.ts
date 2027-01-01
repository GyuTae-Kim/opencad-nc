/**
 * 623차: 공구 준비표와 공구 수명(순수 셈 — 화면은 src/app/kit-ui.ts).
 *
 * - **쓰는 양**(usesOf): 공구마다 부품 하나에 깎는 이송으로 움직인 시간 · 길이 · 고정 사이클로 뚫은 구멍 수. 시간은 적힌 이송으로 길이를 나눈 것이고(가속 · 휴지 · 공구 교환은 날이 닳는 시간이 아니다),
 *   반경 보정을 켠 이동은 옮긴 길의 것이다(622차와 같은 길).
 * - **토막**: 공구를 갈 수 있는 자리로 나눈 것. 급속으로 살에서 빠져나왔다가 다시 들어가는 데마다 새 토막이다. 구멍 하나는 쪼아 뚫어도 토막 하나다.
 * - **갈 자리**(planOf): 수명이 부품 하나보다 길면 부품 사이에서 간다. 짧으면 부품마다 새 공구로 시작해, 가장 적은 공구로 되는 토막의 앞에서 간다. 갈 수 있는 자리가 여럿이면
 *   프로그램이 그 공구를 부르는 자리 → 보통 줄 → 고정 사이클의 가운데 차례로 고른다(가운데에서는 다시 시작하기 어렵다 — restart.ts).
 * - **필요한 길이**(needsOf): 자루와 홀더를 공구 끝까지 내린 공구(slid)로 끝까지 깎아, 몸통이 파고든 깊이를 잰다. 그만큼이 닿지 않는 데 필요한 길이다.
 *   날이 지나간 데에는 자루가 닿지 않으므로 절입(load.ts)과 견주어 긴 쪽이다.
 * - **같은 공구**(idOf): 이름과 지름이 같으면 같은 공구다. 이름이 없으면 파일이나 사용자가 정한 종류 · 지름 · 모서리 R이 모두 같을 때, 아무것도 모르면 그 프로그램의 그 번호로만 본다.
 *
 * 일의 양: 이동 수(토막도 이동 수를 넘지 않는다) + 프로그램 수.
 */
import { FLAG_CYCLE, FLAG_INVERSE_TIME, FLAG_MACHINE_EST, MOVE_RAPID, carried } from './model';
import { cutSpeeds, lengthOf, type LoadSide, type SimLoad } from './sim/load';
import { bodySeen, prepareTool, profileAt, type SimTool, type SimToolRow } from './sim/tool';
import type { CompVia } from './sim/via';

/** 해석한 이동(protocol.ts NcPayload의 것 그대로) */
interface KitDoc {
  units: 'mm' | 'inch';
  lathe?: boolean;
  moves: { count: number; kind: Uint8Array; points: Float64Array; line: Uint32Array; tool: Int32Array; feed: Float32Array; spindle: Float32Array; flags: Uint16Array; arc: Int32Array; hNum: Int16Array; dNum: Int16Array };
  arcs: { center: Float64Array; plane: Uint8Array; sweep: Float64Array };
  timeline: Float64Array;
  pace?: { extra: Float32Array };
  turning?: unknown;
  faces?: unknown;
  holes?: { count: number; move: Uint32Array };
}

/** 토막 하나. at = 갈 때 그 앞에서 가는 이동(옮겨 가기 시작하는 자리), rank = 2 공구를 부르는 자리 · 1 보통 줄 · 0 고정 사이클의 가운데나 이미 지난 줄(되풀이) */
export interface KitPiece {
  at: number;
  sec: number;
  len: number;
  holes: number;
  rank: 0 | 1 | 2;
}
/** 공구 하나가 부품 하나에 쓰는 양. len은 문서의 단위, blind = 이송을 몰라 시간을 셈하지 못한 길이 */
export interface KitUse {
  tool: number;
  sec: number;
  len: number;
  holes: number;
  blind: number;
  /** 공구를 부른 자리마다의 첫 이동 */
  calls: number[];
  h: number[];
  d: number[];
  pieces: KitPiece[];
}

/** 급속으로 이만큼(길이 단위)도 오르지 않았으면 살에서 나온 것이 아니다 */
const RISE = 1e-6;

export function usesOf(nc: KitDoc, via: CompVia | null = null): KitUse[] {
  const { moves: m, arcs, timeline } = nc;
  const p = m.points;
  const path = { kind: m.kind, points: p, arc: m.arc, arcCenter: arcs.center, arcPlane: arcs.plane, arcSweep: arcs.sweep };
  const speed = cutSpeeds(m, arcs, timeline, nc.pace?.extra);
  const holes = new Set<number>(nc.holes ? nc.holes.move.subarray(0, nc.holes.count) : []);
  const by = new Map<number, KitUse & { hs: Set<number>; ds: Set<number> }>();
  /** 마지막으로 깎는 이송이던 이동과 그 공구, 그 이동의 가장 낮은 높이, 그 뒤로 급속이 오른 가장 높은 데 */
  let last = -1;
  let low = 0;
  let top = -Infinity;
  /** 지금 공구를 부른 자리 */
  let call = 0;
  /** 줄마다 처음 지난 이동: 부프로그램이나 되풀이로 다시 지나는 줄에서는 다시 시작할 수 없다 */
  const seen = new Map<number, number>();
  for (let i = 0; i < m.count; i++) {
    if (!i || m.line[i] !== m.line[i - 1]) if (!seen.has(m.line[i]!)) seen.set(m.line[i]!, i);
    const t = m.tool[i]!;
    if (!i || t !== m.tool[i - 1]) call = i;
    if (t < 0) continue;
    let u = by.get(t);
    if (!u) by.set(t, (u = { tool: t, sec: 0, len: 0, holes: 0, blind: 0, calls: [], h: [], d: [], pieces: [], hs: new Set(), ds: new Set() }));
    if (call === i) u.calls.push(i);
    if (m.hNum[i]! >= 0 && !carried(m, i)) u.hs.add(m.hNum[i]!);
    if (m.dNum[i]! >= 0) u.ds.add(m.dNum[i]!);
    if (m.flags[i]! & FLAG_MACHINE_EST) {
      top = Infinity;
      continue;
    }
    if (m.kind[i] === MOVE_RAPID) {
      top = Math.max(top, p[i * 3 + 2]!, p[i * 3 + 5]!);
      continue;
    }
    // ── 길이와 시간 ──
    let len = 0;
    let gone = 0;
    if (via) {
      for (let k = via.at[i]!; k < via.at[i + 1]!; k++) {
        const l = lengthOf(via, k);
        len += l;
        gone += l / (via.rate?.[k] ?? 1);
      }
    } else len = gone = lengthOf(path, i);
    // 역시간은 블록의 시간이 정해져 있다: 적힌 길의 이송으로 바꿔 둔 것이라 적힌 길이로
    if (m.flags[i]! & FLAG_INVERSE_TIME) gone = lengthOf(path, i);
    let sec = speed[i]! > 0 ? (gone / speed[i]!) * 60 : 0;
    // 회전축이 함께 돌면 직선 축의 길이로는 시간이 나오지 않는다
    if (nc.turning) sec = Math.max(sec, timeline[i]! - (i ? timeline[i - 1]! : 0) - (nc.pace?.extra[i] ?? 0));
    // ── 토막 ──
    const hole = holes.has(i);
    const cycle = !!(m.flags[i]! & FLAG_CYCLE);
    const fresh = last < call;
    const out = top > low + RISE || (top > -Infinity && !!(nc.lathe || nc.faces));
    let piece = u.pieces[u.pieces.length - 1];
    if (!piece || fresh || hole || (out && !cycle)) {
      // 물러나기만 하는 급속 다음, 옮겨 가기 시작하는 데
      let at = fresh ? call : last + 1;
      while (!fresh && at < i && Math.hypot(p[at * 3 + 3]! - p[at * 3]!, p[at * 3 + 4]! - p[at * 3 + 1]!) < RISE && p[at * 3 + 5]! > p[at * 3 + 2]!) at++;
      const inside = !fresh && (seen.get(m.line[at]!)! < at || (hole && !!(m.flags[last]! & FLAG_CYCLE)));
      u.pieces.push((piece = { at, sec: 0, len: 0, holes: 0, rank: fresh ? 2 : inside ? 0 : 1 }));
    }
    const n = hole ? 1 : 0;
    piece.sec += sec;
    piece.len += len;
    piece.holes += n;
    u.sec += sec;
    u.len += len;
    u.holes += n;
    if (!(sec > 0)) u.blind += len;
    last = i;
    low = Math.min(p[i * 3 + 2]!, p[i * 3 + 5]!);
    top = -Infinity;
  }
  const sorted = (s: Set<number>): number[] => [...s].sort((a, b) => a - b);
  return [...by.values()].filter((u) => u.pieces.length).map(({ hs, ds, ...u }) => ({ ...u, h: sorted(hs), d: sorted(ds) }));
}

// ───────────────────────── 수명 ─────────────────────────

/** 수명을 세는 것: 깎는 분 · 길이(mm) · 구멍 수 */
export type LifeBy = 'min' | 'len' | 'holes';
export const LIFE_BY: readonly LifeBy[] = ['min', 'len', 'holes'];
export interface Life {
  by: LifeBy;
  value: number;
}
/** 쓴 양을 수명의 단위로. inch = 문서의 단위 */
export const spent = (x: Pick<KitPiece, 'sec' | 'len' | 'holes'>, by: LifeBy, inch: boolean): number => (by === 'min' ? x.sec / 60 : by === 'len' ? x.len * (inch ? 25.4 : 1) : x.holes);

export interface KitPlan {
  /** 부품 하나에 드는 몫(1 = 수명 전부) */
  share: number;
  /** 공구 하나로 되는 부품 수(하나도 안 되면 0) */
  every: number;
  /** 부품 하나에 드는 공구 수(부품 가운데서 갈아야 할 때만 1보다 크다) */
  per: number;
  /** 부품 가운데서 가는 자리(토막의 번호) */
  cuts: number[];
  /** 혼자서도 수명을 넘는 토막 */
  over: number[];
}
const SLACK = 1 + 1e-9;

/** pieces의 쓴 양(차례대로)과 수명에서, 언제 어디서 갈지 */
export function planOf(cost: readonly number[], rank: readonly number[], life: number): KitPlan | null {
  const all = cost.reduce((a, b) => a + b, 0);
  if (!(all > 0) || !(life > 0)) return null;
  const most = life * SLACK;
  if (all <= most) return { share: all / life, every: Math.floor((life / all) * SLACK), per: 1, cuts: [], over: [] };
  const out: KitPlan = { share: all / life, every: 0, per: 0, cuts: [], over: [] };
  /** 토막 [a, b)를 가장 적은 공구로 */
  const chain = (a: number, b: number): void => {
    if (a >= b) return;
    if (a) out.cuts.push(a);
    // 뒤에서부터 채운, 묶음마다의 가장 이른 시작
    const early: number[] = [];
    let sum = 0;
    let from = b;
    for (let i = b - 1; i >= a; i--) {
      if (sum + cost[i]! > most) {
        early.push(from);
        sum = 0;
      }
      sum += cost[i]!;
      from = i;
    }
    out.per += early.length + 1;
    let start = a;
    let i = a;
    for (let k = early.length - 1; k >= 0; k--) {
      sum = 0;
      for (i = start; i < b && sum + cost[i]! <= most; i++) sum += cost[i]!;
      // [가장 이른 시작, 가장 늦은 시작] 가운데 좋은 자리, 같으면 늦은 데(공구를 더 쓴다)
      let best = i;
      for (let q = i; q >= early[k]!; q--) if (rank[q]! > rank[best]!) best = q;
      out.cuts.push((start = best));
    }
  };
  let from = 0;
  for (let i = 0; i < cost.length; i++) {
    if (cost[i]! <= most) continue;
    chain(from, i);
    if (i) out.cuts.push(i);
    out.over.push(i);
    out.per += Math.ceil(cost[i]! / most);
    from = i + 1;
  }
  chain(from, cost.length);
  return out;
}

/** 이동 at이 그 줄을 몇 번째 지나는 것인가 */
export function passOf(m: Pick<KitDoc['moves'], 'line'>, at: number): number {
  let n = 0;
  for (let i = 0; i <= at; i++) if (m.line[i] === m.line[at] && (!i || m.line[i - 1] !== m.line[i])) n++;
  return n;
}

/** 부품을 적은 차례로 만들 때 드는 공구 수. jobs = 프로그램마다의 [만들 수, 부품 하나의 몫, 부품 하나에 드는 공구 수] */
export function toolsFor(jobs: readonly (readonly [parts: number, share: number, per: number])[]): number {
  let tools = 0;
  /** 쥔 공구에 남은 몫 */
  let left = 0;
  for (const [parts, share, per] of jobs) {
    if (!(parts > 0) || !(share > 0)) continue;
    if (share > SLACK) {
      // 부품마다 새 공구로 시작하고, 마지막 공구도 다음 프로그램에 쓰지 않는다
      tools += parts * per;
      left = 0;
      continue;
    }
    const now = Math.min(parts, Math.floor((left / share) * SLACK + 1e-12));
    left -= now * share;
    const rest = parts - now;
    if (!rest) continue;
    const every = Math.floor(SLACK / share);
    const more = Math.ceil(rest / every);
    tools += more;
    left = 1 - (rest - (more - 1) * every) * share;
  }
  return tools;
}

// ───────────────────────── 필요한 길이 ─────────────────────────

/** 몸통이 시작하는 높이(거의 0 — 0이면 몸통이 없는 공구다) */
const TIP = 1e-6;
/**
 * 자루와 홀더를 공구 끝까지 내린 공구. 자루 지름을 모르면 날과 같다고 본다. 구멍을 뚫는 공구(drills)는 쪼아 뚫어도 칩이 나오게 구멍 깊이만큼의 날이 있어야 하므로,
 * 자루를 칸 몇 개만큼 굵게 해 구멍의 벽에서 잰다
 */
export const slid = (t: SimTool, cell: number, drills: boolean): SimTool => {
  const { fluteLen: _f, holderAt: _h, ...rest } = t;
  return { ...rest, fluteLen: TIP, shankDia: Math.max(t.shankDia || t.diameter, drills ? t.diameter + 6 * cell : 0), ...(t.holderDia ? { holderAt: TIP } : {}) };
};
/** 공구 끝에서 잰 길이(문서의 단위). null = 재지 못함(칸보다 얇게 깎거나 몸통이 칸에 견주어 가늘거나 치수를 모름) */
export interface KitNeed {
  flute: number | null;
  reach: number | null;
}
/** tools = 깎은 공구들(slid를 한 것), hits = slid로 깎아 닿은 이동마다의 [공구, 자루 0 · 홀더 1, 깊이], cell = 칸의 크기 */
export function needsOf(load: SimLoad, hits: Iterable<readonly [tool: number, part: number, depth: number]>, tools: readonly { number: number; tool: SimTool }[], cell: number): Map<number, KitNeed> {
  const deep = new Map<string, number>();
  for (const [tool, part, depth] of hits) deep.set(`${tool} ${part}`, Math.max(deep.get(`${tool} ${part}`) ?? 0, depth));
  const out = new Map<number, KitNeed>();
  for (const { number, tool } of tools) {
    const own = load.tools.find((t) => t.tool === number);
    const sides = [own?.side, own?.down].filter((s): s is LoadSide => !!s);
    // 닿아 지나지만 칸보다 얇게 깎은 데는 얼마나 깊은지 모른다
    const thin = !!load.faint?.some((f) => f.tool === number) || sides.some((s) => (s.kinds ?? [s]).some((k) => k.cut?.conds.some((c) => c.faint)));
    const p = prepareTool(tool);
    const tip = Math.max(TIP, profileAt(p, p.r));
    /** 몸통이 파고든 만큼과, 날 끝의 비탈 */
    const body = (part: number): number => (deep.has(`${number} ${part}`) ? tip + deep.get(`${number} ${part}`)! : 0);
    const cut = sides.reduce((v, s) => Math.max(v, s.depth?.value ?? 0), 0);
    const shank = tool.shankDia! / 2;
    const flute = Math.max(cut, bodySeen(shank, cell) ? body(0) : 0);
    const reach = tool.holderDia && bodySeen(tool.holderDia / 2, cell) ? Math.max(body(1), flute) : 0;
    // 날보다 굵은 자루를 볼 수 없으면 벽에 닿는지 모른다
    const blind = thin || (shank > p.r * (1 + 1e-9) && !bodySeen(shank, cell));
    out.set(number, { flute: !blind && flute > 0 ? flute : null, reach: reach > 0 ? reach : null });
  }
  return out;
}

// ───────────────────────── 같은 공구 ─────────────────────────

/** 무엇을 보고 알아보나: 이름과 지름 · 종류와 치수 · 번호뿐(다른 프로그램의 것과 같다고 하지 않는다) */
export type IdBy = 'name' | 'size' | 'number';
/** 여러 프로그램에서 같은 공구를 알아보는 이름. 길이는 mm로 */
export function idOf(row: SimToolRow, name: string | undefined, units: 'mm' | 'inch'): { id: string; by: IdBy } {
  const mm = (v: number): number => Math.round(v * (units === 'inch' ? 25.4 : 1) * 1000) / 1000;
  const { tool, diameterFrom, kindFrom, number } = row;
  const known = diameterFrom !== 'default';
  const own = (name ?? '').normalize('NFKC').toUpperCase().replace(/\s+/g, ' ').trim();
  // 이름이 번호뿐이면 이름이 아니다
  if (own && !/^T?\d+$/.test(own)) return { id: `${own}|${known ? mm(tool.diameter) : ''}`, by: 'name' };
  if (known && kindFrom !== 'default') return { id: `${tool.kind}|${mm(tool.diameter)}|${tool.kind === 'bull' ? mm(tool.corner) : tool.kind === 'drill' ? `${tool.angle}${tool.tip ? ` ${mm(tool.tip)}` : ''}` : ''}`, by: 'size' };
  return { id: `T${number}`, by: 'number' };
}

/** 프로그램마다의 [번호, 이름표]에서 모든 프로그램에 드는 공구 자리 수: 한 프로그램이 같은 공구를 두 번호로 부르면 자리도 둘이다 */
export function pocketsOf(programs: readonly (readonly string[])[]): number {
  const most = new Map<string, number>();
  for (const ids of programs) {
    const n = new Map<string, number>();
    for (const id of ids) n.set(id, (n.get(id) ?? 0) + 1);
    for (const [id, k] of n) most.set(id, Math.max(most.get(id) ?? 0, k));
  }
  return [...most.values()].reduce((a, b) => a + b, 0);
}
