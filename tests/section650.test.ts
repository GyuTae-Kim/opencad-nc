/**
 * 650차: 도면의 단면 읽기(src/section.ts)와 테이퍼 · 원호가 든 모양의 선반 길(src/craft-form.ts · craft-turn.ts), 깎은 것을 다시 재기(src/craft-form-check.ts). 답은 손셈이다.
 * 무작위로 그린 단면을 앱 밖의 작은 선반으로 깎아 견준 것은 README 650차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { roadAlong, type TurnForm } from '../src/craft-form';
import { makeTurn, type TurnCraftJob, type TurnCraftPart, type TurnCraftTool } from '../src/craft-turn';
import { checkTurn, type TurnSeen } from '../src/craft-turn-check';
import { writeTurn, type TurnCraftHead } from '../src/craft-turn-write';
import { arcEdge, distanceTo, lineEdge, pointAt, type Edge } from '../src/rest-curve';
import { readSection, type Section, type SectionAsk } from '../src/section';

const end = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const r3 = (v: number): number => Math.round(v * 1e3) / 1e3 + 0;
const show = (l: readonly Edge[]): string[] => l.map((e) => `${r3(e.ax)},${r3(e.ay)}${e.r ? ` ${e.sweep > 0 ? '볼록' : '오목'}${r3(e.r)}` : ''} → ${r3(e.bx)},${r3(e.by)}`);
/** 꼭짓점들을 잇는 선. 셋째 수는 그 점 다음 원호의 가운데와 도는 각 */
const path = (...l: [number, number][]): Edge[] => l.slice(1).map((p, k) => lineEdge(...l[k]!, ...p));
const ASK: SectionAsk = { out: [], in: [], axis: 'x', chuck: 'low', whole: false, at: 'low', dia: false, face: 0, stop: { out: null, in: null }, tol: 0.01, mm: 1 };
const read = (o: Partial<SectionAsk>): Section => readSection({ ...ASK, ...o });
const form = (o: Partial<SectionAsk>, side: 'out' | 'in' = 'out'): string[] => ((s) => (s.ok ? show(s.form[side]!.edges) : [s.fault, ...s.at.map(r3).map(String)]))(read(o));
/** 척이 왼쪽: ⌀20 × 10, 테이퍼로 ⌀30까지 20, 턱, ⌀40 × 10. 축이 Y0이다 */
const HALF = path([0, 0], [40, 0], [40, 10], [30, 10], [10, 15], [10, 20], [0, 20], [0, 0]);
const WANT = ['0,10 → -10,10', '-10,10 → -30,15', '-30,15 → -30,20', '-30,20 → -40,20'];
const mapped = (l: readonly Edge[], f: (x: number, y: number) => [number, number]): Edge[] => l.map((e) => lineEdge(...f(e.ax, e.ay), ...f(e.bx, e.by)));

describe('도면의 단면 읽기', () => {
  it('어느 쪽으로 돌려 그렸든, 나누거나 거꾸로 적었든 같은 단면이다', () => {
    const turned = (f: (x: number, y: number) => [number, number]): Edge[][] => [mapped(HALF, f).reverse()];
    expect([
      form({ out: [HALF] }),
      form({ out: turned((x, y) => [5 - x, y + 3]), chuck: 'high' }),
      form({ out: turned((x, y) => [y + 7, x]), axis: 'y' }),
      form({ out: turned((x, y) => [y, 50 - x]), axis: 'y', chuck: 'high' }),
      form({ out: turned((x, y) => [x, 9 - y]), at: 'high' }),
      form({ out: [HALF, mapped(HALF, (x, y) => [x, -y])], whole: true, at: 'mid' }),
      form({ out: HALF.map((e) => [e]) }),
      form({ out: [mapped(HALF, (x, y) => [x, 2 * y])], dia: true }),
    ]).toEqual(Array(8).fill(WANT));
    const s = read({ out: [mapped(HALF, (x, y) => [x + 100, y + 6])] });
    expect(s.ok && [s.axis, s.most, s.length, s.bore]).toEqual([6, 40, 40, null]);
  });
  it('세로가 지름인 도면을 반지름으로 읽으면 두 배다: 가장 굵은 지름에 그대로 나온다', () => {
    const l = [mapped(HALF, (x, y) => [x, 2 * y])];
    expect([false, true].map((dia) => ((s) => s.ok && s.most)(read({ out: l, dia })))).toEqual([80, 40]);
  });
  it('들어갔다 나오는 데는 메우고 앞과 뒤 · 가장 깊은 데 · 두께를 말한다. 뒤쪽으로 가늘어지는 데도 그렇다', () => {
    // ⌀20 가운데 폭 4, 깊이 1.5의 홈, 구면처럼 부푼 데(가장 굵은 ⌀30) 뒤의 내려가는 쪽, 뒤쪽 모따기 1
    const ball = arcEdge(10, 5, 10, 0, Math.PI);
    const l = [...path([40, 0], [40, 10], [34, 10], [34, 8.5], [30, 8.5], [30, 10], [20, 10], [20, 5]), ball, ...path([0, 5], [0, 14], [-5, 14], [-6, 13], [-6, 0])];
    const s = read({ out: [l] });
    expect(s.ok && [show(s.form.out!.edges), s.form.out!.dips.map((d) => [d.from, d.to, d.z, d.w, d.t].map(r3))]).toEqual([['0,10 → -21.34,10', '-21.34,10 볼록10 → -30,15', '-30,15 → -46,15'], [[-6, -10, -10, 8.5, 1.5], [-20, -21.34, -20, 5, 5], [-30, -46, -40, 5, 10]]]);
  });
  it('안은 가장 가까운 선이다: 닫힌 반쪽 단면 하나를 바깥과 안에 함께 고른다. 막힌 구멍은 바닥에서 그친다', () => {
    const pipe = [...path([40, 6], [40, 10], [10, 10], [10, 20], [0, 20], [0, 0], [15, 0], [15, 4], [30, 4], [30, 6], [40, 6])];
    const s = read({ out: [pipe], in: [pipe], at: 0 });
    expect(s.ok && [s.bore, show(s.form.in!.edges), s.form.in!.dips]).toEqual([12, ['0,-6 → -10,-6', '-10,-6 → -10,-4', '-10,-4 → -25,-4', '-25,-4 → -25,0'], []]);
  });
  it('구멍의 계단마다 저쪽 모서리를 축을 가로질러 그려도 구멍은 거기서 끝나지 않는다. 막힌 바닥은 그대로 바닥이다', () => {
    // 온 단면: ⌀40 × 40, 구멍 ⌀24 × 15 → ⌀16 × 30. 앞면과 계단에 온 지름의 선, 바닥의 선
    const one = path([0, 0], [0, 20], [40, 20], [40, 12], [25, 12], [25, 8], [10, 8], [10, 0]);
    const all = [one, mapped(one, (x, y) => [x, -y]), path([40, -12], [40, 12]), path([25, -8], [25, 8]), path([25, 8], [25, 3])];
    const s = read({ out: all, in: all, whole: true, at: 'mid' });
    expect(s.ok && show(s.form.in!.edges)).toEqual(['0,-12 → -15,-12', '-15,-12 → -15,-8', '-15,-8 → -30,-8', '-30,-8 → -30,0']);
  });
  it('끝의 Z를 넣으면 거기서 그치거나, 모양보다 척 쪽이면 끝의 지름 그대로 더 간다', () => {
    expect([-20, -45].map((z) => form({ out: [HALF], stop: { out: z, in: null } }).at(-1))).toEqual(['-10,10 → -20,12.5', '-30,20 → -45,20']);
  });
  it('읽을 수 없으면 까닭과 자리를 준다', () => {
    const arc = [...path([0, 0], [40, 0], [40, 10], [30, 10]), arcEdge(30, 20, 10, -Math.PI / 2, -Math.PI / 2), ...path([20, 20], [0, 20], [0, 0])];
    const low = mapped(HALF, (x, y) => [x, x < 20 && y > 16 ? -y + 1 : -y]);
    expect([
      form({}),
      form({ out: [HALF], at: 5 }),
      form({ out: [HALF], whole: true }),
      form({ out: [HALF, low], whole: true, at: 0 }),
      form({ out: [path([40, 0], [40, 10], [30, 10]), path([29, 10.25], [10, 15], [0, 15])] }),
      form({ out: [arc], dia: true }),
      form({ out: [path([5, 0], [5, 10])] }),
      form({ out: [HALF], in: [path([30, 4], [10, 4])], at: 0 }),
      form({ out: [HALF], in: [HALF] }),
      form({ out: [HALF], stop: { out: 1, in: null } }),
    ]).toEqual([['none'], ['both', '30', '10'], ['half', '0'], ['uneven', '-30.2', '40', '38'], ['gap', '-10', '-11'], ['arc', '-10', '20'], ['flat'], ['mouth', '-10', '0'], ['solid'], ['past', '1', '0']]);
  });
});

const T = (o: Partial<TurnCraftTool> = {}): TurnCraftTool => ({ call: 1, offset: null, way: 'chuck', r: 0.8, width: 0, dia: 0, angle: 118, bar: 0, css: false, speed: 1000, max: null, feed: 0.2, ...o });
const P = (o: Partial<TurnCraftPart>): TurnCraftPart => ({ kind: 'finish', side: 'out', tool: T(), down: 20, leave: 0, z: 0, q: 0, width: 0, dia: 0, start: 0, pitch: 0, depth: 0, times: 0, run: 0, over: 0, ...o });
const J = (f: Partial<Record<'out' | 'in', Edge[]>>, ...parts: TurnCraftPart[]): TurnCraftJob => ({ stock: { outer: 50, inner: 0, front: 0, length: 100, grip: 30 }, clear: 3, gap: 2, safe: { dia: 150, z: 80 }, face: 0, out: [], in: [], mm: 1, form: Object.fromEntries(Object.entries(f).map(([k, edges]): [string, TurnForm] => [k, { edges, dips: [] }])), parts });
const FANUC: TurnCraftHead = { dialect: 'fanuc', inch: false, diameter: true, wcs: '', cool: false };
function built(job: TurnCraftJob): { lines: string[]; left: number[][]; seen(change?: (t: string) => string): TurnSeen } {
  const got = end(makeTurn(job));
  if (!got.ok) throw new Error(JSON.stringify(got.whys));
  const made = writeTurn(job, got.cuts, FANUC);
  const b = made.blocks[made.blocks.length - 1]!;
  return { lines: made.text.split('\r\n').slice(b.from, b.to), left: (got.cuts.at(-1)!.left ?? []).map((q) => [q.z, q.w, q.t].map(r3)), seen: (change = (t) => t) => end(checkTurn(job, got.cuts, made, FANUC, parseForView('a.nc', new TextEncoder().encode(change(made.text)), { dialect: 'fanuc', lathe: true } as never).nc as never)) };
}
const whys = (job: TurnCraftJob): unknown[] => ((g) => (g.ok ? [] : g.whys.map((w) => [w.side && w.part < 0 ? w.side : w.part, w.text, ...w.at.map(r3)])))(end(makeTurn(job)));
const drill = P({ kind: 'drill', tool: T({ call: 3, r: 0, dia: 18 }), z: -30 });
const bore = P({ side: 'in', tool: T({ call: 4, bar: 10 }) });

describe('테이퍼와 원호의 길', () => {
  /** ⌀20 → ⌀30, 길이 20: 기울기 1 ÷ 4 */
  const taper = path([0, 10], [-20, 15]);
  it('테이퍼: 날 끝은 노즈만큼 옮긴 선을 간다. 귀에 남는 살은 귀에서 노즈까지다', () => {
    // 노즈의 가운데: (0.8 · 1 ÷ √17, 10 + 0.8 · 4 ÷ √17)에서 기울기 1/4로 Z−19.2까지 → 반지름 15.6246. 날 끝은 거기서 0.8씩
    const q = built(J({ out: taper }, P({})));
    expect([q.lines.filter((l) => /^G1/.test(l)).slice(-2), q.left]).toEqual([['G1 X29.649 Z-20.', 'G1 X54.'], [[-20, 15, 0.215]]]);
    const seen = q.seen();
    expect(seen.ok && seen.facts.form.out.map((x) => [x.kind, ...x.want.map(r3), ...x.have.map((v) => Math.round(v * 50) / 50)])).toEqual([['taper', 21, 29, 21, 29]]);
  });
  it('안쪽도 같은 식이고 부호만 반대다: 구멍은 척으로 갈수록 가늘다', () => {
    const q = built(J({ in: path([0, -15], [-20, -10]) }, drill, bore));
    expect([q.lines.filter((l) => /^G1/.test(l)).slice(-2), q.left, q.seen().ok]).toEqual([['G1 X20.351 Z-20.', 'G1 X14.'], [[-20, -10, 0.215]], true]);
  });
  it('652차: 귀에 남은 둥근 살은 그 귀의 곁에서만 센다: 떨어진 나사는 제 지름으로 짓고, 턱에 붙은 홈은 제 깊이로 나눈다', () => {
    const edges = path([0, 10], [-20, 10], [-20, 15], [-40, 15]);
    const thread = P({ kind: 'thread', tool: T({ call: 5, r: 0 }), dia: 20, pitch: 1, depth: 0.3, start: 0, z: -12, times: 2, run: 3, over: 1 });
    // ⌀20에서 ⌀18까지 깊이 1. 턱(⌀30)은 홈의 척 쪽 벽에 붙어 있다
    const groove = P({ kind: 'groove', tool: T({ call: 6, r: 0, width: 2 }), z: -20, width: 3, dia: 18, q: 0 });
    const got = end(makeTurn(J({ out: edges }, P({ down: 30 }), thread, groove)));
    expect(got.ok ? got.cuts.slice(1).map((c) => r3(c.deep)) : got.whys).toEqual([r3(0.3 * Math.SQRT1_2), r3(1 + 0.8 * (Math.SQRT2 - 1))]);
  });
  it('구면의 끝: 축을 지나서 들어가 반지름 + 노즈의 원호로 돈다', () => {
    const q = built(J({ out: [arcEdge(-10, 0, 10, 0, Math.PI / 2), lineEdge(-10, 10, -20, 10)] }, P({ down: 30 })));
    expect([q.lines.find((l) => /^G3/.test(l)), q.lines.find((l) => /^G1 X-1\.6/.test(l)), q.seen().ok]).toEqual(['G3 X20. Z-10.8 I0. K-10.8', 'G1 X-1.6 Z0. F0.2', true]);
  });
  it('노즈보다 작게 오목한 원호와 노즈보다 짧은 턱: 길은 겉의 어느 점에도 노즈보다 가까이 가지 않는다', () => {
    const edges = [...path([0, 10], [-5, 10]), arcEdge(-5, 10.3, 0.3, -Math.PI / 2, -Math.PI / 2), ...path([-5.3, 10.3], [-5.3, 10.6], [-5.6, 10.6], [-5.6, 11], [-5.9, 11], [-5.9, 11.2], [-15, 11.2])];
    const road = roadAlong(edges, false, 0.8, 2, 30).slice(1);
    let least = Infinity;
    for (const e of edges) for (let k = 0; k <= 40; k++) for (const q of road) least = Math.min(least, distanceTo(q, ...(pointAt(e, k / 40) as [number, number])));
    expect([r3(least), built(J({ out: edges }, P({}))).seen().ok]).toEqual([0.8, true]);
  });
  it('층은 넣은 깊이를 넘지 않고 테이퍼 앞에서 그치며, 남은 계단은 길을 한 번 따라가 깎는다', () => {
    const q = built(J({ out: taper }, P({ kind: 'rough', down: 4, leave: 0.5 })));
    // 살 15 − 0.5를 넷으로: 3.625씩. 셋째 층은 노즈의 가운데가 반지름 14.925인 데서 테이퍼의 길(0.315, 11.261에서 기울기 1/4)에 닿는다: Z−14.34 − 0.8
    expect([q.lines.flatMap((l, k) => (/^G0 X[\d.]+$/.test(l) && /^G1 Z/.test(q.lines[k + 1]!) ? [`${l.slice(3)} ${q.lines[k + 1]!.split(' ')[1]}`] : [])), ((s) => s.ok && Math.round(s.facts.deep[0]! * 100) / 100)(q.seen())]).toEqual([['X42.75 Z-19.5', 'X35.5 Z-19.5', 'X28.25 Z-15.14'], 3.63]);
  });
  it('지은 글이 조금만 달라도 내지 않는다: 굵게 · 가늘게 · 원호를 거꾸로 · 테이퍼를 곧게', () => {
    const q = built(J({ out: [...taper, arcEdge(-20, 20, 5, -Math.PI / 2, -Math.PI / 2), lineEdge(-25, 20, -30, 20)] }, P({})));
    const said = (f: (t: string) => string): unknown => ((s) => (s.ok ? 'ok' : s.fault))(q.seen(f));
    expect([said((t) => t), said((t) => t.replace(/^G2 /m, 'G3 ')), said((t) => t.replace(/^G1 X(2\d\.\d+) Z/m, (_, x: string) => `G1 X${(Number(x) + 0.06).toFixed(3)} Z`)), said((t) => t.replace('Z-20.', 'Z-20.1'))]).toEqual(['ok', 'path', 'warn', 'warn']);
  });
  it('지을 수 없으면 까닭을 준다: 앞면 · 척의 조 · 소재보다 굵음 · 구멍이 없음 · 바 · 벽 · 깎을 살', () => {
    const far = path([0, 10], [-69, 10]);
    expect([
      whys({ ...J({ out: taper }, P({})), stock: { outer: 50, inner: 0, front: 1, length: 100, grip: 30 } }),
      whys(J({ out: far }, P({}))),
      // 겉에 비스듬히 닿아 끝나면 날은 그 자리를 노즈만큼 지난다: 66.6에서 끝나도 67.4까지 간다
      whys(J({ out: path([0, 10], [-50, 10], [-66.6, 26.6]) }, P({}))),
      whys(J({ out: path([0, 26], [-20, 26]) }, P({}))),
      whys(J({ in: path([0, -15], [-20, -10]) }, bore)),
      whys(J({ in: path([0, -15], [-20, -10]) }, drill, P({ side: 'in', tool: T({ call: 4, bar: 17 }) }))),
      whys(J({ out: taper, in: path([0, -12], [-20, -8]) }, P({}))),
      whys(J({ out: taper }, P({ down: 3 }))),
      whys(J({ in: path([0, -8.5], [-20, -8]) }, drill, bore)),
    ]).toEqual([
      [[0, 'front', 1, 0]],
      [[0, 'grip', -69, -67]],
      [['out', 'big', 53.2, 50]],
      [['out', 'big', 52, 50]],
      [[0, 'hole', -20]],
      [[1, 'bar', 17, 18, 16]],
      [[-1, 'wall', expect.any(Number), expect.any(Number), expect.any(Number)]],
      [[0, 'thick', 15, 3]],
      [[1, 'nothing', 17, 18]],
    ]);
  });
});
