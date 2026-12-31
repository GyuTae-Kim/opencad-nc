/**
 * 647차: 선반의 가공 짓기(src/craft-turn.ts · craft-turn-write.ts · craft-turn-check.ts). 답은 손셈이다.
 * 무작위로 지은 글을 앱의 해석기가 아닌 작은 선반으로 돌려 본 것은 README 647차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { makeTurn, reach, roadOf, stairsOf, type TurnCraftJob, type TurnCraftPart, type TurnCraftTool, type TurnStep, type TurnWhy } from '../src/craft-turn';
import { checkTurn, type TurnSeen } from '../src/craft-turn-check';
import { turnToolRows } from '../src/sim/turn-setup';
import { TURN_CRAFT_DIALECTS, writeTurn, type TurnCraftHead, type TurnCraftText } from '../src/craft-turn-write';

const end = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const T = (o: Partial<TurnCraftTool> = {}): TurnCraftTool => ({ call: 1, offset: null, way: 'chuck', r: 0.8, width: 0, dia: 0, angle: 118, bar: 0, css: true, speed: 180, max: 2500, feed: 0.2, ...o });
const P = (o: Partial<TurnCraftPart>): TurnCraftPart => ({ kind: 'face', side: 'out', tool: T(), down: 2, leave: 0, z: 0, q: 0, width: 0, dia: 0, start: 0, pitch: 0, depth: 0, times: 0, run: 0, over: 0, ...o });
const S = (dia: number, z: number, o: Partial<TurnStep> = {}): TurnStep => ({ dia, z, edge: 'sharp', size: 0, root: 0.8, ...o });
/** ⌀50 봉, 길이 100 가운데 30을 물었다: 조의 앞면은 앞면에서 70, 여유 3 */
const J = (o: Partial<TurnCraftJob>): TurnCraftJob => ({ stock: { outer: 50, inner: 0, front: 0, length: 100, grip: 30 }, clear: 3, gap: 2, safe: { dia: 150, z: 80 }, face: 0, out: [], in: [], parts: [], ...o });
const FANUC: TurnCraftHead = { dialect: 'fanuc', inch: false, diameter: true, wcs: '', cool: false };
function built(job: TurnCraftJob, head = FANUC): { made: TurnCraftText; seen: (text?: string) => TurnSeen; ops: string[][] } {
  const got = end(makeTurn(job));
  if (!got.ok) throw new Error(JSON.stringify(got.whys));
  const made = writeTurn(job, got.cuts, head);
  const seen = (text = made.text): TurnSeen => end(checkTurn(job, got.cuts, made, head, parseForView(head.dialect === 'siemens' ? 'a.mpf' : 'a.nc', new TextEncoder().encode(text), { dialect: head.dialect, lathe: true } as never).nc! as never));
  const lines = made.text.split('\r\n');
  return { made, seen, ops: made.blocks.map((b) => lines.slice(b.from, b.to)) };
}
const whys = (job: TurnCraftJob): [string, ...number[]][] => {
  const got = end(makeTurn(job));
  return got.ok ? [] : got.whys.map((w: TurnWhy) => [`${w.side ? `${w.side}${w.step! + 1} ` : w.part < 0 ? '' : `${w.part + 1} `}${w.text}`, ...w.at.map((v) => Math.round(v * 1e3) / 1e3)]);
};
const rough = (o: Partial<TurnCraftPart> = {}): TurnCraftPart => P({ kind: 'rough', down: 2.5, leave: 0.3, ...o });
const finish = (o: Partial<TurnCraftPart> = {}): TurnCraftPart => P({ kind: 'finish', tool: T({ call: 2, r: 0.4, feed: 0.1 }), down: 0.6, ...o });
const drill = (o: Partial<TurnCraftPart> = {}): TurnCraftPart => P({ kind: 'drill', tool: T({ call: 3, r: 0, dia: 10, css: false, speed: 1200 }), z: -25, ...o });
const BAR = T({ call: 4, r: 0.4, bar: 6, feed: 0.1 });

describe('노즈의 길', () => {
  const road = (list: TurnStep[], d: number): (number | string)[][] => roadOf(0, stairsOf(list, 'out'), d, 2, 30).slice(1).map((e) => [e.r ? `원호 ${Math.round(e.r * 1e3) / 1e3}` : '곧게', ...[e.bx, e.by].map((v) => Math.round(v * 1e3) / 1e3)]);
  it('모따기는 두 끝을 노즈만큼 돌고, 볼록한 둥글림은 그만큼 크게, 오목한 둥글림은 작게 돈다', () => {
    // ⌀20 × 10(모따기 1, 귀 1.5) 뒤에 ⌀30 × 20(둥글림 2). d = 0.5
    expect(road([S(20, -10, { edge: 'chamfer', size: 1, root: 1.5 }), S(30, -20, { edge: 'round', size: 2, root: 0 })], 0.5)).toEqual([['곧게', -0.646, 10.354], ['원호 0.5', -1, 10.5], ['곧게', -8.5, 10.5], ['원호 1', -9.5, 11.5], ['곧게', -9.5, 13], ['원호 2.5', -12, 15.5], ['곧게', -19.5, 15.5], ['곧게', -19.5, 30]]);
  });
  it('노즈보다 낮은 턱이 이어지면 이웃한 귀의 원이 만나는 데서 갈아탄다: 날이 두 귀 모두에 닿는다', () => {
    // ⌀20 뒤에 턱 0.5씩, 길이 0.6씩. d = 2의 원들이 서로 겹친다
    const list = [S(20, -5, { root: 0 }), S(21, -5.6, { root: 0 }), S(22, -20, { root: 0 })];
    const at = roadOf(0, stairsOf(list, 'out'), 2, 2, 30);
    // 길의 모든 점은 세 귀에서 2 이상 떨어져 있고, 갈아타는 점은 두 귀에서 꼭 2다
    const corners = [[-5, 10.5], [-5.6, 11]] as const;
    const gaps = at.slice(1).map((e) => corners.map(([z, w]) => Math.round(Math.hypot(e.bx - z, e.by - w) * 1e6) / 1e6));
    expect([gaps.every(([a, b]) => a! >= 2 - 1e-6 && b! >= 2 - 1e-6), gaps.some(([a, b]) => a === 2 && b === 2), Math.round(reach(at, 12.9) * 1e3) / 1e3]).toEqual([true, true, -4.976]);
  });

  it('첫 계단이 노즈와 남길 살을 더한 것보다 짧거나 꼭 같아도 앞의 공기에서 45도로 들어간다', () => {
    for (const z of [-1.1, -0.7]) {
      const [lead] = roadOf(0, stairsOf([S(30, z, { root: 0 })], 'out'), 1.1, 2, 30);
      expect([lead!.bx <= 1.1 + 1e-9, Math.round((lead!.ax - lead!.bx) * 1e6), Math.round((lead!.by - lead!.ay) * 1e6)]).toEqual([true, 2e6, 2e6]);
    }
    const got = built(J({ out: [S(30, -1.1, { root: 0.4 })], parts: [rough(), finish({ down: 0.7 })] })).seen();
    expect(got.ok && got.facts.out).toEqual([[30, -1.1]]);
  });
});

describe('지은 글', () => {
  it('앞면 · 황삭 · 정삭: X는 지름이고, 가장 빠른 회전수를 막은 뒤에 주속 일정을 켠다', () => {
    const { ops, made, seen } = built(J({ stock: { outer: 50, inner: 0, front: 1.5, length: 100, grip: 30 }, out: [S(40, -30, { edge: 'chamfer', size: 1 })], parts: [P({ down: 1 }), rough({ down: 3 }), finish()] }));
    const head = made.text.split('\r\n');
    expect(head.slice(head.indexOf('T0101 (OD TURN CR=0.8)'), head.indexOf('G0 X54. Z3.5'))).toEqual(['T0101 (OD TURN CR=0.8)', 'G50 S2500', 'G96 S180 M3', 'G0 X150. Z80.']);
    // 노즈의 가운데가 축에 오도록 X-1.6까지. 1.5를 두 층으로
    expect(ops[0]!.slice(1, 9)).toEqual(['G0 X54. Z3.5', 'G0 Z0.75', 'G1 X-1.6 F0.2', 'G0 Z2.75', 'G0 X54.', 'G0 Z0.', 'G1 X-1.6', 'G0 Z2.']);
    // 황삭은 25에서 20.3까지 4.7을 둘로. 층은 턱 앞 0.3에서 멈추고 45도로 물러난다
    expect(ops[1]!.slice(0, 5)).toEqual(['G0 X54. Z2.', 'G0 X45.3', 'G1 Z-29.7 F0.2', 'G0 X49.3 Z-27.7', 'G0 Z2.']);
    // 정삭: 모따기는 날 끝에서 r(1 − tan 22.5°)만큼 비켜 지나고, 귀는 둥글림 0.8에서 노즈 0.4를 뺀 원호
    expect(ops[2]!.slice(3)).toEqual(['G1 X37.766 Z-0.117 F0.1', 'G1 X39.766 Z-1.117', 'G3 X40. Z-1.4 I-0.283 K-0.283', 'G1 Z-29.6', 'G2 X40.8 Z-30. I0.4 K0.', 'G1 X54.', 'G0 Z2.', 'G0 X150. Z80.']);
    const got = seen();
    expect(got.ok && [got.facts.out, got.facts.front, got.facts.skin.out]).toEqual([[[40, -30]], 0, [0, 0]]);
  });
  it('드릴 · 안지름 · 홈 · 나사 · 절단: 나눠 들어가고, 바는 축 쪽으로 물러나고, 나사는 늘 같은 Z에서 시작하고, 절단한 뒤에는 X로만 나온다', () => {
    const job = J({
      out: [S(30, -30, { root: 0.4 })],
      in: [S(16, -12, { root: 0.4 })],
      parts: [rough({ down: 5, leave: 0 }), finish(), drill({ q: 9 }), P({ kind: 'rough', side: 'in', tool: BAR, down: 1.5, leave: 0.2 }), P({ kind: 'finish', side: 'in', tool: BAR, down: 0.5 }), P({ kind: 'groove', tool: T({ call: 5, r: 0, width: 3, css: false, speed: 600, feed: 0.05 }), z: -20, width: 3, dia: 26 }), P({ kind: 'thread', tool: T({ call: 6, r: 0, css: false, speed: 800 }), dia: 30, start: 0, z: -18, pitch: 1.5, depth: 0.9, times: 4, run: 4, over: 0.5 }), P({ kind: 'part', tool: T({ call: 5, r: 0, width: 3, css: false, speed: 600, feed: 0.05 }), z: -28 })],
    });
    // 정삭할 살이 없으면(황삭이 남기지 않음) 깎을 두께는 노즈가 귀에 남긴 것뿐이다
    const { ops, seen } = built(job);
    expect(ops[2]!.slice(1)).toEqual(['G0 X0. Z2.', 'G1 Z-8.333 F0.2', 'G0 Z2.', 'G0 Z-6.333', 'G1 Z-16.667', 'G0 Z2.', 'G0 Z-14.667', 'G1 Z-25.', 'G0 Z2.', 'G0 X150. Z80.']);
    expect(ops[3]!.slice(1, 7)).toEqual(['G0 X6. Z2.', 'G0 X12.8', 'G1 Z-11.8 F0.1', 'G0 X8.8 Z-9.8', 'G0 Z2.', 'G0 X15.6 Z2.2']);
    expect(ops[5]).toEqual(['G0 X150. Z80.', 'G0 X54. Z2.', 'G0 Z-20.', 'G0 X34.', 'G1 X26. F0.05', 'G0 X54.', 'G0 Z2.', 'G0 X150. Z80.']);
    // 골 0.9를 √(1/4) · √(2/4) … 로: 단면적이 횟수마다 같다
    expect(ops[6]!.filter((l) => l.startsWith('G32') || /^G0 X2/.test(l) || l === 'G0 Z4.')).toEqual(['G0 Z4.', 'G0 X29.1', 'G32 Z-18.5 F1.5', 'G0 Z4.', 'G0 X28.727', 'G32 Z-18.5 F1.5', 'G0 Z4.', 'G0 X28.441', 'G32 Z-18.5 F1.5', 'G0 Z4.', 'G0 X28.2', 'G32 Z-18.5 F1.5', 'G0 Z4.']);
    expect(ops[7]!.slice(-5)).toEqual(['G0 Z-31.', 'G1 X0. F0.05', 'G0 X54.', 'G0 Z2.', 'G0 X150. Z80.']);
    // 바깥의 턱은 절단이 함께 지웠다
    const got = seen();
    expect(got.ok && [got.facts.out, got.facts.in]).toEqual([[[30, NaN]], [[16, -12]]]);
  });
  it('남길 살보다 얇게 있던 데는 황삭이 건드리지 않고, 지을 수 없는 가공의 까닭이 뒤의 가공으로 번지지 않는다', () => {
    // 끝 계단 ⌀49.4는 봉에서 0.3뿐이다: 남길 살 0.5보다 얇다
    const got = built(J({ out: [S(40, -10), S(49.4, -30, { root: 0 })], parts: [rough({ leave: 0.5 })] })).seen();
    expect(got.ok && got.facts.skin.out!.map((v) => Math.round(v * 1e3) / 1e3)).toEqual([0.5, 0.5]);
    // 척에 닿는 황삭 뒤의 정삭과 나사는 황삭이 된 것으로 치고 본다
    const thread = P({ kind: 'thread', tool: T({ call: 6, r: 0, css: false }), dia: 40, start: 0, z: -20, pitch: 1.5, depth: 0.9, times: 4, run: 4, over: 1 });
    expect(whys(J({ stock: { outer: 50, inner: 0, front: 0, length: 100, grip: 70 }, out: [S(40, -30)], parts: [rough(), finish(), thread] }))).toEqual([['1 grip', -30, -27], ['2 grip', -30, -27]]);
  });
  it('컨트롤러 넷, 지름과 반지름, mm와 인치에서 다시 읽은 단면이 같다', () => {
    const heads = TURN_CRAFT_DIALECTS.flatMap((dialect) => [true, false].flatMap((diameter) => (diameter || dialect === 'linuxcnc' || dialect === 'siemens' ? [false, true].map((inch): TurnCraftHead => ({ dialect, diameter, inch, wcs: 'G54', cool: true })) : [])));
    const said = heads.map((h) => {
      const k = h.inch ? 1 / 32 : 1;
      const t = (o: Partial<TurnCraftTool>): TurnCraftTool => T({ ...o, r: (o.r ?? 0.8) * k, feed: 0.2 * k });
      const job: TurnCraftJob = { ...J({}), stock: { outer: 48 * k, inner: 0, front: 0, length: 96 * k, grip: 32 * k }, clear: 2 * k, gap: 2 * k, safe: { dia: 160 * k, z: 80 * k }, out: [S(32 * k, -24 * k, { edge: 'round', size: 2 * k, root: 0.8 * k })], parts: [P({ kind: 'rough', tool: t({}), down: 4 * k, leave: 0.32 * k }), P({ kind: 'finish', tool: t({ call: 2, r: 0.4 }), down: 0.8 * k })] };
      const { made, seen } = built(job, h);
      const got = seen();
      return [made.text.includes(h.diameter ? 'X IS DIAMETER' : 'X IS RADIUS'), got.ok ? got.facts.out.map(([d, z]) => [Math.round((d / k) * 100) / 100, Math.round((z / k) * 100) / 100]) : got];
    });
    expect(said).toEqual(heads.map(() => [true, [[32, -24]]]));
  });
});

describe('짓지 않는 까닭', () => {
  const step = [S(40, -30)];
  it('척 · 소재 · 모양: 어디까지 되는지를 함께 준다', () => {
    expect([
      whys(J({ out: [S(40, -68)], parts: [rough()] })),
      whys(J({ out: [S(60, -30)], parts: [rough()] })),
      whys(J({ out: [S(40, -10), S(30, -30)], parts: [rough()] })),
      whys(J({ out: [S(40, -10, { edge: 'chamfer', size: 9.5 })], parts: [rough()] })),
      whys(J({ stock: { outer: 50, inner: 0, front: 2, length: 100, grip: 30 }, out: step, parts: [rough()] })),
      whys(J({ safe: { dia: 52, z: 80 }, out: step, parts: [rough()] })),
      whys(J({ out: [S(20, -30, { edge: 'chamfer', size: 2 })], in: [S(17, -10)], parts: [rough()] })),
      whys(J({ stock: { outer: 50, inner: 50, front: 0, length: 100, grip: 30 }, parts: [P({ z: -1 })] })),
      whys(J({ parts: [rough()] })),
      whys(J({ out: step, parts: [rough({ down: 1e-5 })] })),
    ]).toEqual([[['1 grip', -68, -67]], [['out1 big', 60, 50]], [['out2 back', 30, 40]], [['out1 corner', 10.3, 10]], [['1 front', 2, 0]], [['safe', 52, 80, 54, 2]], [['wall', -0, 16, 17]], [['stock', 50, 50]], [['1 shape']], [['1 many', 470000]]]);
  });
  it('날: 노즈가 귀보다 크거나, 앞을 향했거나, 막는 회전수가 없거나, 같은 번호가 다른 날이다', () => {
    expect([
      whys(J({ out: step, parts: [rough(), finish({ tool: T({ call: 2, r: 1.2 }), down: 1 })] })),
      whys(J({ out: step, parts: [rough({ tool: T({ way: 'front' }) })] })),
      whys(J({ out: step, parts: [rough({ tool: T({ max: null }) })] })),
      whys(J({ out: step, parts: [rough(), drill({ tool: T({ r: 0, dia: 8, css: false }) })] })),
      whys(J({ out: step, parts: [rough(), drill({ tool: T({ call: 3, offset: 1, r: 0, dia: 8, css: false }) })] })),
    ]).toEqual([[['2 nose', 1.2, 0.8, 0.166]], [['1 hand']], [['1 cap']], [['2 tool', 1]], [['2 offset', 1]]]);
  });
  it('차례: 황삭 없는 정삭, 구멍 없는 안지름, 굵은 바, 얕은 드릴, 절단한 뒤의 가공', () => {
    const bore = (bar: number): TurnCraftPart => P({ kind: 'rough', side: 'in', tool: T({ call: 4, r: 0.4, bar }), down: 1 });
    const cut = P({ kind: 'part', tool: T({ call: 5, r: 0, width: 3 }), z: -40 });
    expect([
      whys(J({ out: step, parts: [finish()] })),
      whys(J({ in: [S(16, -12, { root: 0.4 })], parts: [bore(6)] })),
      whys(J({ in: [S(16, -12, { root: 0.4 })], parts: [drill(), bore(9)] })),
      // 118도 드릴의 끝은 3.004이라 Z-14면 제 지름은 Z-10.996까지다
      whys(J({ in: [S(16, -12, { root: 0.4 })], parts: [drill({ z: -14 }), bore(6)] })),
      whys(J({ out: step, parts: [cut, rough()] })),
      whys(J({ parts: [P({ z: 1 })] })),
    ]).toEqual([[['1 thick', 5, 0.6]], [['1 hole', -12]], [['2 bar', 9, 10, 8]], [['2 hole', -12]], [['2 gone', 1]], [['1 nothing', 1, 0]]]);
  });
  it('홈과 나사: 날보다 좁은 홈, 앞면 밖의 홈, 바로 뒤에 턱이 있는 나사, 소재 안에서 시작하는 나사', () => {
    const groove = (o: Partial<TurnCraftPart>): TurnCraftPart => P({ kind: 'groove', tool: T({ call: 5, r: 0.1, width: 3, css: false }), z: -20, width: 4, dia: 36, ...o });
    const thread = (o: Partial<TurnCraftPart>): TurnCraftPart => P({ kind: 'thread', tool: T({ call: 6, r: 0, css: false }), dia: 40, start: 0, z: -20, pitch: 1.5, depth: 0.9, times: 4, run: 4, over: 1, ...o });
    const job = (...parts: TurnCraftPart[]): TurnCraftJob => J({ out: step, parts: [rough(), finish(), ...parts] });
    expect([
      whys(job(groove({ width: 2 }))),
      whys(job(groove({ z: -3 }))),
      whys(job(thread({ z: -29 }))),
      whys(job(thread({ run: 0.5 }))),
      whys(job(thread({ dia: 42 }))),
      whys(job(groove({}), thread({}))),
    ]).toEqual([[['3 narrow', 2, 3]], [['3 edge', 1, 0]], [['3 runout', -29, 1]], [['3 lead', 0.5, 0.9]], [['3 thick', 40, 42]], []]);
  });
});

describe('저장하기 전의 확인', () => {
  const job = J({ out: [S(40, -30, { edge: 'chamfer', size: 1 })], parts: [rough(), finish(), P({ kind: 'part', tool: T({ call: 5, r: 0, width: 3, css: false }), z: -31 })] });
  it('지은 글이 한 군데만 달라져도 내지 않는다: 지름 · 회전수의 한도 · 이송의 단위 · 물러남 · 공구', () => {
    const { made, seen } = built(job);
    const spoil = (a: string | RegExp, b: string): string => {
      const t = made.text.replace(a, b);
      expect(t).not.toBe(made.text);
      return t;
    };
    const fault = (t: string): string => ((s) => (s.ok ? '' : s.fault))(seen(t));
    expect([seen().ok, fault(spoil('G1 Z-29.6', 'G1 Z-29.5')), fault(spoil('G50 S2500', 'G50 S9000')), fault(spoil('G99', 'G98')), fault(spoil(/G0 X54\.\r\nG0 Z2\.\r\n(?=G0 X150\. Z80\.\r\nM5)/, 'G0 Z2.\r\nG0 X54.\r\n')), fault(spoil('T0202', 'T0303'))]).toEqual([true, 'warn', 'state', 'state', 'path', 'state']);
  });
  it('보정 번호만 달라져도 내지 않는다(648차): Fanuc의 T 뒤 두 자리 · Sinumerik의 D · LinuxCNC의 H', () => {
    const own = { ...job, parts: job.parts.map((p, k) => (k === 1 ? { ...p, tool: { ...p.tool, offset: 12 } } : p)) };
    const fault = (dialect: TurnCraftHead['dialect'], a: string, b: string): string[] => {
      const { made, seen } = built(own, { ...FANUC, dialect });
      expect(made.text.split(a).length).toBe(2);
      return [seen(), seen(made.text.replace(a, b))].map((s) => (s.ok ? '' : s.fault));
    };
    expect([fault('fanuc', 'T0212', 'T0202'), fault('haas', 'T0212', 'T0211'), fault('siemens', 'T2 D12', 'T2 D1'), fault('linuxcnc', 'M6 G43 H12', 'M6 G43 H2')]).toEqual([['', 'state'], ['', 'state'], ['', 'state'], ['', 'state']]);
  });
  it('안지름 바의 지름과 드릴의 끝 각을 글에 적고, 저장한 파일을 다시 열 때 읽는다(648차)', () => {
    const { made } = built(J({ in: [S(16, -12, { root: 0.4 })], parts: [drill({ tool: T({ call: 3, r: 0, dia: 10, angle: 140, css: false, speed: 1200 }) }), P({ kind: 'rough', side: 'in', tool: BAR, down: 1.5, leave: 0 })] }));
    const rows = (text: string): (number | string)[][] => {
      const nc = parseForView('a.nc', new TextEncoder().encode(text), { dialect: 'fanuc', lathe: true } as never).nc!;
      const l = text.split('\r\n');
      return turnToolRows(nc as never, (i) => l[i] ?? '', l.length, {}).map((r) => [r.tool.kind, r.tool.angle, r.tool.bar]);
    };
    // 등호 없이 적은 「BORING BAR 16」은 바의 지름인지 들어가는 구멍인지 몰라 전처럼 모른다고 둔다
    expect([rows(made.text), rows(made.text.replace(' BAR=6', ' BAR 6').replace(' TIP=140', ''))]).toEqual([[['drill', 140, 0], ['turn', 118, 6]], [['drill', 118, 0], ['turn', 118, 0]]]);
  });
  it('길이 적으려던 것과 같아도, 깎아 본 모양과 척을 다시 본다', () => {
    const got = end(makeTurn(job));
    if (!got.ok) throw new Error('지어야 함');
    const at = (change: (j: TurnCraftJob) => void): string => {
      const other = structuredClone(job);
      change(other);
      const made = writeTurn(job, got.cuts, FANUC);
      const nc = parseForView('a.nc', new TextEncoder().encode(made.text), { dialect: 'fanuc', lathe: true } as never).nc!;
      const s = end(checkTurn(other, got.cuts, made, FANUC, nc as never));
      return s.ok ? '' : s.fault;
    };
    expect([at(() => {}), at((j) => void (j.out[0]!.dia = 40.1)), at((j) => void (j.out[0]!.dia = 39.9)), at((j) => void (j.stock.grip = 66)), at((j) => void (j.stock.outer = 60)), at((j) => void (j.parts[0]!.down = 2))]).toEqual(['', 'over', 'left', 'grip', 'rapid', 'deep']);
  });
});
