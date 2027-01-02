/**
 * 651차: 들어갔다 나오는 데를 날의 두 변이 닿지 않는 데까지 깎기(src/craft-flank.ts · craft-turn.ts)와, 지은 글을 다시 읽어 변이 닿는지 재기(src/craft-flank-check.ts). 답은 손셈이다.
 * 무작위 단면을 앱 밖의 작은 선반에서 날을 다각형으로 놓고 견준 것은 README 651차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { backOf, reached, restOf, type Lean } from '../src/craft-flank';
import { makeTurn, type TurnCraftJob, type TurnCraftPart, type TurnCraftTool, type TurnCut } from '../src/craft-turn';
import { checkTurn, type TurnSeen } from '../src/craft-turn-check';
import { writeTurn, type TurnCraftHead } from '../src/craft-turn-write';
import { lineEdge, type Edge } from '../src/rest-curve';
import { readSection } from '../src/section';
import { TurnEngine } from '../src/sim/turn';
import { turnToolRows } from '../src/sim/turn-setup';

const end = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const r3 = (v: number): number => Math.round(v * 1e3) / 1e3 + 0;
const tan = (d: number): number => Math.tan((d * Math.PI) / 180);
const sin = (d: number): number => Math.sin((d * Math.PI) / 180);
type Pt = [z: number, r: number];
const path = (...l: Pt[]): Edge[] => l.slice(1).map((p, k) => lineEdge(...l[k]!, ...p));
const show = (l: readonly Edge[]): string[] => l.map((e) => `${r3(e.ax)},${r3(e.ay)} → ${r3(e.bx)},${r3(e.by)}`);
/** 도면의 점들(앞면에서 척 쪽으로)을 단면으로 */
const formOf = (side: 'out' | 'in', ...l: Pt[]): NonNullable<TurnCraftJob['form']> => {
  const s = readSection({ out: [], in: [], [side]: [path(...l)], axis: 'x', chuck: 'low', whole: false, at: 0, dia: false, face: 0, stop: { out: null, in: null }, tol: 0.01, mm: 1 });
  if (!s.ok) throw new Error(s.fault);
  return s.form;
};
type Edgy = Lean & { out: number };
/** 앞날 93도 · 꼭지각 35도인 날: 뒷날 52도, 띄울 각 3도 → 49도로 내려간다 */
const V: Edgy = { lead: 93, trail: 52, spare: 3, long: 16, hold: 12, out: 4 };
const DROP = tan(49);
const T = (call: number, lean: Edgy | null, o: Partial<TurnCraftTool> = {}): TurnCraftTool => ({ call, offset: null, way: 'chuck', r: 0.4, width: 0, dia: 0, angle: 118, bar: 0, css: false, speed: 1000, max: null, feed: 0.2, lean, ...o });
const P = (kind: 'rough' | 'finish', tool: TurnCraftTool, o: Partial<TurnCraftPart> = {}): TurnCraftPart => ({ kind, side: 'out', tool, down: 1.5, leave: kind === 'rough' ? 0.3 : 0, z: 0, q: 0, width: 0, dia: 0, start: 0, pitch: 0, depth: 0, times: 0, run: 0, over: 0, ...o });
const J = (form: TurnCraftJob['form'], ...parts: TurnCraftPart[]): TurnCraftJob => ({ stock: { outer: 50, inner: 0, front: 0, length: 120, grip: 30 }, clear: 3, gap: 2, safe: { dia: 150, z: 80 }, face: 0, out: [], in: [], mm: 1, form, parts });
const FANUC: TurnCraftHead = { dialect: 'fanuc', inch: false, diameter: true, wcs: '', cool: false };
function built(job: TurnCraftJob): { cuts: TurnCut[]; text: string; seen(asked?: TurnCraftJob): TurnSeen } {
  const got = end(makeTurn(job));
  if (!got.ok) throw new Error(JSON.stringify(got.whys));
  const made = writeTurn(job, got.cuts, FANUC);
  return { cuts: got.cuts, text: made.text, seen: (asked = job) => end(checkTurn(asked, got.cuts, made, FANUC, parseForView('a.nc', new TextEncoder().encode(made.text), { dialect: 'fanuc', lathe: true } as never).nc as never)) };
}
const said = (s: TurnSeen): string => (s.ok ? 'ok' : s.fault);
const whys = (...a: Parameters<typeof J>): unknown[] => ((g) => (g.ok ? [] : g.whys.map((w) => [w.part, w.text, ...w.at.map(r3)])))(end(makeTurn(J(...a))));

/** ⌀30에 깊이 3 · 폭 12의 네모 홈, 뒤에 턱 */
const GROOVE: Pt[] = [[0, 15], [-10, 15], [-10, 12], [-22, 12], [-22, 15], [-40, 15], [-40, 20]];
/** 완만한 데(45도)에서 내려가 앞에서는 곧추선 벽인 데: 앞을 향한 날이라야 다 깎인다 */
const HOOK: Pt[] = [[0, 15], [-20, 15], [-20, 10], [-30, 10], [-35, 15], [-60, 15], [-60, 20]];

describe('날이 들어갈 수 있는 데', () => {
  const at = (l: Pt[], lean: Lean, front = false): string[] => show(reached({ bare: path(...l), surface: 25, skin: 0 }, lean, front));
  it('뒷날의 각은 180에서 앞날의 각과 꼭지각을 뺀 것이다', () => {
    expect([backOf(93, 35), backOf(95, 80), backOf(62.5, 55)]).toEqual([52, 5, 62.5]);
  });
  it('앞의 어깨에서 (뒷날의 각 − 띄울 각)으로 내려온 데까지다. 그보다 완만하거나 꼭 같은 비탈은 그대로 깎고, 뒷날과 나란한 비탈에는 살을 남긴다', () => {
    const foot = r3(-10 - 3 / DROP);
    expect(at(GROOVE, V)).toEqual(['0,15 → -10,15', `-10,15 → ${foot},12`, `${foot},12 → -22,12`, '-22,12 → -22,15', '-22,15 → -40,15']);
    const slope = (deg: number): Pt[] => [[0, 15], [-5, 15], [-5 - 4 / tan(deg), 11], [-20, 11]];
    const left = (deg: number): number => restOf(path(...slope(deg)), reached({ bare: path(...slope(deg)), surface: 25, skin: 0 }, V, false), 25, V, 1e-3).length;
    expect([left(30), left(49), left(49.2), left(52)]).toEqual([0, 0, 1, 1]);
  });
  it('날의 길이가 닿는 깊이보다 깊이 들어가지 않고, 누운 앞날은 턱의 밑까지 가지 못한다', () => {
    const deep: Pt[] = [[0, 20], [-5, 20], [-25, 10], [-45, 10]];
    const low = r3(20 - 5 * sin(52));
    expect(at(deep, { ...V, long: 5 }).at(-1)).toBe(`${r3(-5 - (20 - (20 - 5 * sin(52))) / 0.5)},${low} → -45,${low}`);
    const lie = at(GROOVE, { ...V, lead: 75 });
    expect([lie[3], lie[5]]).toEqual([`${r3(-22 + 3 / tan(75))},12 → -22,15`, `${r3(-40 + 10 / tan(75))},15 → -40,25`]);
  });
  it('앞을 향한 날은 뒤집은 그림에서 같다. 홀더의 폭 안에 높은 턱이 있으면 날의 길이만큼만 들어간다', () => {
    // 척 쪽의 45도 비탈로 내려가 앞의 곧추선 벽까지. 벽은 앞날이 닿는다
    expect(at(HOOK, V, true).slice(0, 4)).toEqual(['0,15 → -20,15', '-20,15 → -20,10', '-20,10 → -30,10', '-30,10 → -35,15']);
    // 홀더가 30이면 바닥의 척 쪽 끝에서 Z−60의 소재(반지름 25)에 닿는다: 길이 16의 날은 16 · sin 52 = 12.61까지만
    expect(at(HOOK, { ...V, hold: 32 }, true).some((t) => t.endsWith(`,${r3(25 - 16 * sin(52))}`))).toBe(true);
  });
  it('남은 데마다 어떻게 깎을 수 있는지 가른다: 앞을 향한 날 · 돌려 물리기 · 어느 쪽도 아님', () => {
    const l: Pt[] = [[0, 20], [-5, 20], [-5, 17], [-15, 17], [-18, 20], [-25, 20], [-25, 18], [-30, 18], [-30, 20], [-40, 20], [-40, 19]];
    const bare = path(...l, [-50, 19]);
    const tell = (lean: Lean | null): unknown[] => restOf(bare, lean ? reached({ bare, surface: 25, skin: 0 }, lean, false) : path([0, 20], [-50, 20]), 25, lean, 1e-3).map((q) => [r3(q.from), r3(q.to), r3(q.t), q.front, q.flip]);
    expect(tell({ ...V, trail: 20 })).toEqual([[-5, r3(-5 - 3 / tan(17)), 3, false, false], [-25, -30, 2, false, false], [-40, r3(-40 - 1 / tan(17)), 1, false, true]]);
    // 내려가는 각이 크면 척 쪽에서 내려온 날이 나머지를 마저 깎는다
    expect(tell(V).map((q) => (q as unknown[]).slice(3))).toEqual([[true, true], [true, true], [true, true]]);
    // 각을 모르면 뒤에서 오르기만 하는 데만 안다
    expect(tell(null)).toEqual([[-5, -18, 3, false, false], [-25, -30, 2, false, false], [-40, -50, 1, false, true]]);
  });
});

describe('들어간 데의 길', () => {
  const rough = P('rough', T(1, V, { r: 0.8 }));
  it('층마다 앞 층의 높이에서 비스듬히 내려가고, 곧게 내려가며 깎지 않는다. 정삭은 끊지 않고 지난다', () => {
    const b = built(J(formOf('out', ...GROOVE), rough, P('finish', T(2, V))));
    const slopes = b.cuts[0]!.steps.flatMap((s, i, l) => (i && s.how && !s.arc && s.x < l[i - 1]!.x - 1e-9 ? [(s.x - l[i - 1]!.x) / (s.z - l[i - 1]!.z)] : []));
    expect([slopes.length > 2, slopes.every((v) => v > 0 && v < DROP + 1e-6), said(b.seen())]).toEqual([true, true, 'ok']);
    // 정삭은 급속 없이 한 번에: 들어가는 것 둘 다음은 모두 이송이고 마지막에 나온다
    const how = b.cuts[1]!.steps.map((s) => s.how).join('');
    expect(how).toMatch(/^0{1,3}1+0+$/);
    const s = b.seen();
    expect(s.ok && s.facts.form.out.map((f) => [f.kind, f.z.map(r3), f.want.map(r3), f.have.map((v) => Math.round(v * 50) / 50)])).toEqual([
      ['flat', [0, -10], [30, 30], [30, 30]],
      ['left', [-10, r3(-10 - 3 / DROP)], [24, 24], [29.4, 24.6]],
      ['flat', [r3(-10 - 3 / DROP), -22], [24, 24], [24, 24]],
      ['flat', [-22, -40], [30, 30], [30, 30]],
    ]);
  });
  it('소재와 굵기가 같은 목걸이는 지나가고 그 뒤로 들어간다. 안쪽의 홈도 같은 셈이고, 바에서 나온 길이까지만 들어간다', () => {
    const collar = built(J(formOf('out', [0, 20], [-5, 20], [-5, 25], [-12, 25], [-22, 18], [-30, 18], [-30, 25], [-40, 25]), rough, P('finish', T(2, V))));
    expect([collar.cuts[1]!.spans!.length, said(collar.seen())]).toEqual([2, 'ok']);
    const bore = (out: number): ReturnType<typeof built> => {
      const t = T(4, { ...V, out }, { bar: 12 });
      const j = J(formOf('in', [0, 10], [-10, 10], [-13, 12], [-20, 12], [-20, 10], [-30, 10]), P('rough', t, { side: 'in' }), P('finish', t, { side: 'in' }));
      return built({ ...j, stock: { ...j.stock, inner: 18 } });
    };
    const floor = (b: ReturnType<typeof built>): number => r3(-Math.min(...b.cuts[1]!.after!.map((e) => e.by)));
    expect([floor(bore(4)), said(bore(4).seen()), floor(bore(1)), said(bore(1).seen())]).toEqual([12, 'ok', 11, 'ok']);
  });
  it('앞을 향한 날: 척 쪽을 향한 날이 메워 둔 데를 마저 깎는다. 글에 적은 쪽을 깎기 탭이 읽는다', () => {
    const turn = [P('rough', T(1, null, { r: 0.8 })), P('finish', T(2, null))];
    const back = T(3, V, { way: 'front' });
    const b = built(J(formOf('out', ...HOOK), ...turn, P('rough', back, { leave: 0.2 }), P('finish', back)));
    expect([said(b.seen()), /T0303 \(OD TURN TO FRONT CR=0\.4\)/.test(b.text), show(b.cuts[3]!.after!).slice(0, 4)]).toEqual(['ok', true, ['0,15 → -20,15', '-20,15 → -20,10', '-20,10 → -30,10', '-30,10 → -35,15']]);
    const nc = parseForView('a.nc', new TextEncoder().encode(b.text), { dialect: 'fanuc', lathe: true } as never).nc!;
    const lines = b.text.split('\r\n');
    expect(turnToolRows(nc as never, (i) => lines[i] ?? '', lines.length, {}).map((t) => [t.number, t.tool.tip])).toEqual([[1, 4], [2, 4], [3, 3]]);
    const order = (...l: TurnCraftPart[]): unknown => (whys(formOf('out', ...HOOK), ...l)[0] as unknown[]).slice(0, 2);
    expect([order(P('finish', back)), order(turn[0]!, P('finish', back)), order(...turn, P('finish', T(3, { ...V, hold: 60 }, { way: 'front' }), { down: 9 })), order(...turn, P('finish', T(3, null, { way: 'front' }))), order(P('rough', T(1, V)), P('finish', T(2, { ...V, lead: 130 })))]).toEqual([[0, 'back-first'], [1, 'back-skin'], [2, 'hold'], [2, 'hand'], [1, 'lean']]);
  });
  it('메워 둔 데를 정삭이 한 번에 깊이 먹게 두지 않는다. 얕은 각의 정삭이 못 들어간 데에는 황삭의 살이 남는다고 말한다', () => {
    const form = formOf('out', ...GROOVE);
    expect(whys(form, P('rough', T(1, null, { r: 0.8 })), P('finish', T(2, V)))).toEqual([[1, 'dip', -10, -22, 3.3, 1.5]]);
    const two = built(J(form, rough, P('finish', T(2, { ...V, lead: 95, trail: 32 }))));
    expect([two.cuts[1]!.skins!.map((q) => [r3(q.from), r3(q.to), q.t]), said(two.seen())]).toEqual([[[-10, r3(-10 - 3 / tan(29)), 0.3]], 'ok']);
    const later = built(J(form, P('rough', T(1, null, { r: 0.8 })), P('rough', T(2, V)), P('finish', T(2, V))));
    expect([later.cuts[2]!.skins, said(later.seen())]).toEqual([[], 'ok']);
  });
  it('앞의 굵은 노즈가 벽 밑의 귀에 더 남긴 살도 층으로 걷는다. 끝의 턱이 노즈보다 낮으면 그 턱의 귀를 만지는 데까지 간다', () => {
    // 메운 ⌀30이 Z−40에서 턱에 닿는다: 노즈 1.2에 살 0.3이면 귀에 1.5 · (√2 − 1)만큼 더 남는다
    const wall = built(J(formOf('out', [0, 15], [-20, 15], [-25, 12], [-40, 12], [-40, 20], [-60, 20]), P('rough', T(1, null, { r: 1.2 })), P('rough', T(2, V)), P('finish', T(3, V))));
    // 660차: 앞 층의 비탈까지 이송으로 다가가는 짧은 이동(앞 층보다 높다)은 층이 아니다
    const flat = wall.cuts[1]!.steps.flatMap((s, i, l) => (i && s.how && !s.arc && s.x === l[i - 1]!.x ? [r3(s.x)] : [])).filter((x, i, l) => !l.slice(0, i).some((q) => q < x));
    const more = 1.5 * (Math.SQRT2 - 1);
    expect([flat.slice(0, 2), said(wall.seen())]).toEqual([[r3(15.3 + more - (3 + more) / 3), r3(15.3 + more - (2 * (3 + more)) / 3)], 'ok']);
    const step = built(J(formOf('out', [0, 24], [-6, 24.9], [-7, 23.9]), P('finish', T(1, V, { r: 0.8 }), { down: 4 })));
    const near = Math.min(...step.cuts[0]!.steps.filter((s) => s.how).map((s) => Math.hypot(s.z + 0.8 + 7, s.x + 0.8 - 25)));
    expect([r3(near), said(step.seen())]).toEqual([0.8, 'ok']);
  });
  it('들어간 데의 바닥이 구멍보다 가늘면 짓지 않는다', () => {
    const drill: TurnCraftPart = { ...P('rough', T(3, null, { r: 0, dia: 25 })), kind: 'drill', z: -60 };
    expect([whys(formOf('out', ...GROOVE), drill, rough), whys(formOf('out', ...GROOVE), drill, P('rough', T(1, null)))]).toEqual([[[0, 'wall', expect.any(Number), 24, 25]], []]);
  });
});

describe('다시 읽어 날이 닿는지 재기', () => {
  it('넣은 것보다 뒷날의 각이 작거나, 날이 짧거나, 앞날이 누웠으면 지은 글을 내지 않는다', () => {
    const job = (lean: Edgy): TurnCraftJob => J(formOf('out', [0, 15], [-10, 15], [-13, 11], [-22, 11], [-22, 15], [-40, 15]), P('rough', T(1, lean)), P('finish', T(2, lean)));
    const b = built(job({ ...V, trail: 60 }));
    expect([b.seen(), b.seen(job({ ...V, trail: 50 })), b.seen(job({ ...V, trail: 60, long: 4 })), b.seen(job({ ...V, trail: 60, lead: 80 }))].map(said)).toEqual(['ok', 'flank', 'flank', 'over']);
  });
  it('앞을 향한 날의 홀더가 척에 닿으면 막는다', () => {
    const back = (hold: number): TurnCraftTool => T(3, { ...V, hold }, { way: 'front' });
    const job = (hold: number): TurnCraftJob => J(formOf('out', ...HOOK), P('rough', T(1, null, { r: 0.8 })), P('finish', T(2, null)), P('finish', back(hold), { down: 9 }));
    const b = built(job(12));
    expect([said(b.seen()), said(b.seen(job(60)))]).toEqual(['ok', 'grip']);
  });
});

it('깎기 탭: 들어간 데의 바닥에서 벽을 따라 나오는 날과, 비탈에서 X로만 가는 짧은 걸음은 앞의 비탈을 깎지 않는다. 앞면을 층층이 깎는 것은 그대로다', () => {
  /** 봉 ⌀30 × 40(Z0 ~ −40)에서 이송으로만 가는 날(반지름 0.4)의 끝점들 → z에서의 반지름 */
  const cut = (pts: Pt[], z: number): number => {
    const n = pts.length - 1;
    const e = new TurnEngine({ moves: { count: n, kind: new Uint8Array(n).fill(1), points: Float64Array.from(pts.flatMap(([a, x]) => [x, 0, a])), tool: new Int32Array(n).fill(1), flags: new Uint16Array(n), arc: new Int32Array(n).fill(-1), arcCenter: new Float64Array(0), arcPlane: new Uint8Array(0), arcSweep: new Float64Array(0) }, speed: new Float32Array(n).fill(1), feed: new Float32Array(n).fill(0.1), jobs: Int32Array.of(0), threads: new Int32Array(0), tools: [{ number: 1, tool: { kind: 'turn', tip: 4, r: 0.4, size: 0, angle: 118, bar: 0 } }], stock: { outer: 15, inner: 0, back: -40, front: 0 }, guess: false, comp: null, tol: 0.01 }, false);
    e.advance({ move: n, frac: 0 });
    const s = e.solid.find(z);
    return r3(s.iv.length ? s.iv.at(-2)! + ((s.iv.at(-1)! - s.iv.at(-2)!) * (z - s.z0)) / (s.z1 - s.z0) : 0);
  };
  // ⌀28에서 45도로 0.5만 내려가 곧게 나온다: 비탈의 Z−7.7은 노즈의 가운데가 지난 선(반지름 14.3)에서 0.4 · √2 아래다
  expect(cut([[2, 14], [-8, 14], [-8.5, 13.5], [-8.5, 16]], -7.7)).toBe(r3(14.3 - 0.4 * Math.SQRT2));
  // 짧은 선으로 적은 비탈(0.01마다 0.011 내려감)에 반올림으로 Z가 그대로인 걸음이 끼어 있다
  const fine: Pt[] = [[2, 15], [-8, 15]];
  for (let k = 1; k <= 150; k++) fine.push([-8 - k * 0.01, 15.001 - k * 0.011], [-8 - k * 0.01, 15 - k * 0.011]);
  expect(Math.abs(cut(fine, -8.5) - (15.4 - 0.99 - 0.4 * Math.hypot(1, 1.1)))).toBeLessThan(0.003);
  // Z−0.9까지 앞면을 축에서 바깥으로: 노즈의 지름보다 두꺼운 여유까지 걷힌다
  expect(cut([[1, 0], [-0.9, 0], [-0.9, 16]], -0.05)).toBe(0);
  // 밖에서 ⌀10까지 앞면을 두 층으로: 가운데 남은 기둥에 두 노즈 사이의 잔 턱(0.09)이 남지 않는다
  expect(cut([[2, 16], [-0.5, 16], [-0.5, 5], [1, 5], [1, 16], [-1, 16], [-1, 5]], -0.35)).toBe(5);
});
