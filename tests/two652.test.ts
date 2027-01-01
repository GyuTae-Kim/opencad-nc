/**
 * 652차: 선반 부품을 두 물림으로 다 깎기(src/craft-two.ts). 답은 손셈이다.
 * 무작위로 지은 부품을 앱 밖의 작은 선반으로 이어 깎아 견준 것은 README 652차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { makeTurn, type TurnCraftJob, type TurnCraftPart, type TurnCraftTool, type TurnCut } from '../src/craft-turn';
import { checkTurn, type TurnSeen } from '../src/craft-turn-check';
import { writeTurn, type TurnCraftHead } from '../src/craft-turn-write';
import { barrelsOf, planTwo, secondJob, seeTwo, type TwoAsk } from '../src/craft-two';
import { lineEdge, type Edge } from '../src/rest-curve';
import { TurnSolid } from '../src/sim/turn-solid';

const end = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const r3 = (v: number): number => Math.round(v * 1e3) / 1e3 + 0;
const path = (...l: [number, number][]): Edge[] => l.slice(1).map((p, k) => lineEdge(...l[k]!, ...p));
/** ⌀20 × 20, ⌀30 × 30, ⌀16 × 30. 앞면이 X0이고 축이 Y0이다 */
const SHAFT = path([0, 10], [-20, 10], [-20, 15], [-50, 15], [-50, 8], [-80, 8]);
const tool = (call: number, r: number, more: Partial<TurnCraftTool> = {}): TurnCraftTool => ({ call, offset: null, way: 'chuck', r, width: 0, dia: 0, angle: 0, bar: 0, css: false, speed: 1000, max: null, feed: 0.2, lean: null, ...more });
const op = (kind: TurnCraftPart['kind'], t: TurnCraftTool, more: Partial<TurnCraftPart> = {}): TurnCraftPart => ({ kind, side: 'out', tool: t, z: 0, q: 0, width: 0, dia: 0, start: 0, pitch: 0, depth: 0, times: 0, run: 0, over: 0, leave: 0, down: 2, ...more });
const both = (lean: TurnCraftTool['lean'] = null): TurnCraftPart[] => [op('face', tool(1, 0.8)), op('rough', tool(1, 0.8, { lean }), { leave: 0.2 }), op('finish', tool(2, 0.4, { lean }))];
const LEAN = { lead: 93, trail: 52, spare: 3, long: 16, hold: 0, out: 0 };
const cutoff = (z: number): TurnCraftPart => op('part', tool(8, 0, { width: 3 }), { z });
type Over = Partial<Omit<TwoAsk, 'grip' | 'second' | 'first'>> & { edges?: Edge[]; hole?: 1 | 2 | null; bore?: Edge[]; grip?: Partial<TwoAsk['grip']>; second?: Partial<TwoAsk['second']>; parts?: TurnCraftPart[]; length?: number; stop?: number };
const askOf = ({ edges = SHAFT, bore, grip, second, parts = both(), length = 120, stop, ...o }: Over = {}): TwoAsk => ({
  section: { out: [edges], in: bore ? [bore] : [], axis: 'x', chuck: 'low', whole: false, at: 0, dia: false, face: 0, stop: { out: null, in: stop ?? null }, tol: 0.01, mm: 1 },
  first: { stock: { outer: 32, inner: 0, front: 1, length, grip: 25 }, clear: 2, gap: 1, safe: { dia: 100, z: 50 }, face: 0, out: [], in: [], mm: 1, parts },
  split: -50,
  lap: 1,
  hole: null,
  ...o,
  second: { face: 0, rest: 1.5, safe: 50, parts: both(), ...second },
  grip: { from: -20, to: -50, dia: 30, deep: 40, wide: 20, high: 15, least: 0.5, ...grip },
});
const HEAD: TurnCraftHead = { dialect: 'fanuc', inch: false, diameter: true, wcs: 'G54', cool: false };
const build = (job: TurnCraftJob): { job: TurnCraftJob; cuts: TurnCut[]; text: string; seen: Extract<TurnSeen, { ok: true }> } => {
  const got = end(makeTurn(job));
  if (!got.ok) throw new Error(JSON.stringify(got.whys));
  const made = writeTurn(job, got.cuts, HEAD);
  const seen = end(checkTurn(job, got.cuts, made, HEAD, parseForView('a.nc', new TextEncoder().encode(made.text), { dialect: 'fanuc', lathe: true }).nc as never));
  if (!seen.ok) throw new Error(JSON.stringify(seen));
  return { job, cuts: got.cuts, text: made.text, seen };
};
const plan = (o: Over = {}): Extract<ReturnType<typeof planTwo>, { ok: true }>['plan'] => ((p) => {
  if (!p.ok) throw new Error(JSON.stringify(p.whys));
  return p.plan;
})(planTwo(askOf(o)));
const second = (o: Over = {}): ReturnType<typeof secondJob> => ((p) => secondJob(p, build(p.first).seen.solid, 0.01))(plan(o));
/** 두 글을 모두 짓고 이어 깎아 견준다 */
const run = (o: Over = {}): { one: ReturnType<typeof build>; two: ReturnType<typeof build>; held: Extract<ReturnType<typeof secondJob>, { ok: true }>['held']; got: ReturnType<typeof seeTwo> extends Generator<void, infer T> ? T : never } => {
  const p = plan(o);
  const one = build(p.first);
  const next = secondJob(p, one.seen.solid, 0.01);
  if (!next.ok) throw new Error(JSON.stringify(next.whys));
  const two = build(next.job);
  return { one, two, held: next.held, got: end(seeTwo({ plan: p, held: next.held, solid: two.seen.solid, one, two, tol: 0.01 })) };
};
const whys = (o: Over): unknown => ((p) => (p.ok ? ((s) => (s.ok ? 'ok' : s.whys.map((w) => [w.text, ...w.at.map(r3)])))(second(o)) : p.whys.map((w) => [w.text, ...w.at.map(r3)])))(planTwo(askOf(o)));

describe('두 물림', () => {
  it('깎고 남은 모양을 뒤집는다: 두 번 뒤집으면 처음과 같고, 척 쪽은 잘라 낸다', () => {
    const s = new TurnSolid(-50, 0, 0, 10);
    s.carve({ z: [-20, 0], a: [6, 4], b: [1e9, 1e9] }, 1);
    const once = TurnSolid.of(s.turned(-30, 5));
    expect([once.first.z0, r3(once.volume()), once.find(6).iv, once.find(30).iv.map(r3), TurnSolid.of(once.turned(5, 5)).find(-10).iv.map(r3)]).toEqual([5, r3(s.volume() - Math.PI * 100 * 20), [0, 0, 4, 6], [0, 0, 10, 10], [0, 0, 6, 4]]);
  });
  it('둘째의 원점은 다 깎은 길이에서 잰다: 길이 80의 부품이면 멈춤쇠는 Z-80, 조의 앞면은 거기서 40. 이어 깎은 모양이 도면과 같다', () => {
    const { two, held, got } = run();
    const { stock } = two.job;
    expect([held.stop, held.jaw, held.saw, held.long, stock.front, stock.length, stock.left!.at(-1)!.z1, got.ok && [r3(got.facts.seam), got.facts.wall]]).toEqual([-80, -40, -81.5, 20, 1.5, 81.5, 1.5, [0, null]]);
    // 둘째의 첫 급속은 남은 살의 앞에서 소재의 지름 밖에 온다. 나누는 자리(둘째의 Z-30)는 ⌀30의 턱이라 노즈의 가운데가 그 위에 올 때 그친다
    const lines = two.text.split('\r\n');
    const z = lines.flatMap((l) => ((m) => (m ? [Number(m[1])] : []))(/^G.*Z(-?[\d.]+)/.exec(l)));
    expect([lines.filter((l) => l.startsWith('G0'))[1], z.reduce((q, v) => Math.min(q, v)), lines.slice(1, 4)]).toEqual(['G0 X34. Z2.5', -30.8, ['(PART TURNED AROUND - MAX D32 Z-80 TO Z1.5)', '(PART STOP AT Z-80)', '(CHUCK JAWS AT Z-40)']]);
  });
  it('첫 물림이 겹쳐 더 깎지 않으면 이음매에 턱이 남으므로 짓지 않는다. 첫 물림에서 굵어지는 턱이 끝이면 괜찮다', () => {
    expect([whys({ lap: 0.2 }), whys({ lap: 0, split: -20, grip: { from: 0, to: -20, dia: 20, deep: 12 } })]).toEqual([[['lap', 0.2, 0.4]], 'ok']);
  });
  it('나누는 자리 · 앞면의 살 · 무는 데가 맞지 않으면 까닭과 수를 말한다', () => {
    const cone = path([0, 10], [-20, 10], [-40, 15], [-60, 15], [-60, 8], [-80, 8]);
    const thread = op('thread', tool(4, 0), { dia: 20, pitch: 1, depth: 0.3, start: 0, z: -10, times: 2, run: 2, over: 1 });
    expect([
      whys({ split: -90 }),
      whys({ split: -30, edges: cone }),
      whys({ parts: both().slice(0, 2) }),
      whys({ parts: [...both(), cutoff(-81)], second: { rest: 1.5 } }),
      whys({ second: { rest: 45 } }),
      // 조가 ⌀20의 데까지 덮으면 ⌀30의 턱이 걸린다 / 고른 원통에 닿지 않음 / 지름의 0.8배를 물어야 하는데 20
      whys({ grip: { from: 0, to: -20, dia: 20, deep: 30, wide: 20 } }),
      whys({ grip: { deep: 15, wide: 10 } }),
      whys({ grip: { least: 0.8 } }),
      whys({ split: -20, grip: { from: 0, to: -20, dia: 20, deep: 12 }, parts: [...both(), thread] }),
    ]).toEqual([[['split', -90, -80, 0]], [['slope', -30]], [['finish']], [['rest-part', 1.5, 1]], [['rest-long', 45, 39]], [['hold-big', -30, 30, 20]], [['hold-none', -5, -15, -20, -50, 20]], [['hold-short', 20, 30, 0.667, 0.8]], [['hold-thread', 0, -10, 0, -12]]]);
  });
  it('첫 물림의 비탈이 내려온 바로 뒤에서 나눠도 둘째의 노즈가 그 비탈을 파고들지 않는다: 가운데가 나누는 자리의 위에 오기 앞에 비탈에 닿아 그친다', () => {
    // ⌀30에서 45도로 내려와 ⌀20. 나누는 자리는 비탈의 끝
    const edges = path([0, 15], [-40, 15], [-45, 10], [-80, 10]);
    const { two, got } = run({ edges, split: -45, lap: 2, parts: both(LEAN), grip: { from: 0, to: -40, deep: 30 } });
    const low = two.cuts.at(-1)!.steps.filter((s) => s.how).slice(0, -1).reduce((q, s) => (s.z < q.z ? s : q));
    // 노즈 0.4의 가운데가 나누는 자리(둘째의 Z-35)의 위: 비탈을 탄 높이 = 10 + 0.4 × √2. 날 끝은 거기서 0.4씩
    expect([got.ok, r3(low.z), r3(low.x)]).toEqual([true, -35.4, r3(10 + 0.4 * Math.SQRT2 - 0.4)]);
  });
  it('다 깎이지 않는 데가 있으면 어느 물림의 어디에 얼마나 남고, 어느 쪽 날이면 되는지 말한다', () => {
    // 첫 물림의 깊이 1, 폭 4의 여유 홈: 날의 꼴이 없으면 메워 두고, 넣으면 비탈만 남는다
    const edges = path([0, 10], [-8, 10], [-8, 9], [-12, 9], [-12, 10], [-20, 10], [-20, 15], [-50, 15], [-50, 8], [-80, 8]);
    const left = (o: Over): unknown => ((g) => (g.ok || !('left' in g) ? g : g.left.map((q) => [q.setup, Math.round(q.from), Math.round(q.to), r3(Math.round(q.t * 10) / 10), q.way, q.move])))(run({ edges, ...o }).got);
    const groove = op('groove', tool(7, 0, { width: 2 }), { z: -12, width: 4, dia: 18 });
    expect([left({}), left({ parts: both(LEAN) }), run({ edges, parts: [...both(), groove] }).got.ok]).toEqual([[[1, -8, -12, 1, 'shape', null]], [[1, -8, -9, 1, 'front', null]], true]);
    // 가운데의 굵은 데 뒤쪽 모따기: 턱에서 나누면 첫 물림의 것이 되어 메워진다. 모따기의 앞으로 옮기라고 말하고, 옮기면 된다(둘째의 노즈가 이미 걷은 몫을 빼면 0.3)
    const bevel = path([0, 10], [-20, 10], [-20, 15], [-49, 15], [-50, 14], [-50, 8], [-80, 8]);
    expect([left({ edges: bevel }), run({ edges: bevel, split: -49, grip: { from: -20, to: -49 } }).got.ok]).toEqual([[[1, -49, -50, 0.3, 'other', -49]], true]);
  });
  it('둘째에서 뚫는 구멍은 부품의 저쪽 끝을 지나야 하고, 조가 무는 데의 벽이 얇아지는 것을 잰다', () => {
    const bore = path([0, 5], [-80, 5]);
    const drill = (z: number): TurnCraftPart => op('drill', tool(5, 0, { dia: 10, angle: 118 }), { z, q: 0 });
    const { held, got } = run({ bore, hole: 2, second: { parts: [...both().slice(0, 1), drill(-84), ...both().slice(1)] } });
    expect([held.wall, got.ok && [r3(got.facts.held!), r3(got.facts.wall!.t)]]).toEqual([null, [10, 3]]);
    // 첫 물림에서 뚫었는데 둘째의 앞면까지 이르지 않으면 막이 남는다
    const short = run({ bore, hole: 1, parts: [...both().slice(0, 1), drill(-70), ...both().slice(1)] }).got;
    expect(!short.ok && 'left' in short && short.left.map((q) => [q.setup, q.way])).toEqual([[1, 'hole']]);
  });
  it('앞을 향한 날의 홀더는 조의 앞면을 넘어도 조보다 높이 지나면 되고, 조의 높이를 모르면 막는다', () => {
    // 둘째의 여유 홈을 앞을 향한 날로. 홀더의 폭 20은 조의 앞면 너머까지 뻗는다
    const edges = path([0, 10], [-20, 10], [-20, 15], [-50, 15], [-50, 9], [-60, 9], [-60, 8], [-63, 8], [-63, 9], [-80, 9]);
    const back = { ...LEAN, hold: 20 };
    const parts = [...both(LEAN), op('rough', tool(3, 0.4, { way: 'front', lean: back }), { leave: 0.1, down: 1 }), op('finish', tool(3, 0.4, { way: 'front', lean: back }))];
    const of = (high: number, known: boolean): unknown => {
      const s = second({ edges, second: { parts }, grip: { from: -20, to: -50, deep: 47, wide: 25, high, least: 0 } });
      if (!s.ok) return s.whys;
      const { jaw: _, ...stock } = s.job.stock;
      const g = end(makeTurn(known ? s.job : { ...s.job, stock }));
      return g.ok ? 'ok' : g.whys[0]!.text;
    };
    expect([of(2, true), of(12, true), of(2, false)]).toEqual(['ok', 'hold', 'hold']);
  });
  it('물릴 수 있는 원통은 나누는 자리보다 앞의 곧은 데다', () => {
    expect(barrelsOf(plan().first.form!.out, -35)).toEqual([{ from: 0, to: -20, dia: 20 }, { from: -20, to: -35, dia: 30 }]);
  });
});
