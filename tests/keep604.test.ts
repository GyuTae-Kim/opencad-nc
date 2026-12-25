/**
 * 604차: 목표 모양과 견준 뒤에 간직한 것으로 다시 견주기(src/sim/keep.ts · shape.ts cutView · flip.ts prepare)와, 워커가 요청을 받는 차례(shape-protocol.ts shapeJob).
 * 답은 간직한 것 없이 처음부터 셈한 것과 높이 지도 · 표시 · 그물까지 비트로 견주고, 다시 깎지 않았는지는 마디에 찍은 선분의 수로 센다.
 * 606차: 고운 답에 앞서 보내는 성긴 칸의 어림(shape.ts coarser)도 여기서 본다
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MOVE_FEED, MOVE_RAPID } from '../src/model';
import { compareFlip } from '../src/sim/flip';
import { HeightGrid, gridFor } from '../src/sim/grid';
import { Keep } from '../src/sim/keep';
import { coarser, compareShapes, type ShapeInput, type ShapeSide } from '../src/sim/shape';
import { shapeJob, type ShapeDone, type ShapeReply, type ShapeRough } from '../src/sim/shape-protocol';
import { compareSides } from '../src/sim/sides';
import { readStl } from '../src/sim/target';
import type { PreparedTool } from '../src/sim/tool';
import { binary, boxes } from './stl-parts';

const FILE = binary(boxes([[0, 0, 0, 40, 30, 12, 1], [0, 12, 8, 40, 16, 12, 0], [10, 0, 0, 14, 30, 3, 0], [0, 0, 5, 40, 3, 8, 0]]));
const PART = readStl(FILE);
const TOOLS: PreparedTool[] = [
  { code: 0, r: 2, rc: 0, flat: 2, slope: 0 },
  { code: 1, r: 3, rc: 3, flat: 0, slope: 0 },
];
const at = (x: number, y: number, z: number): Float64Array => Float64Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1, x, y, z]);
/** 점들을 차례로 지나는 물림(둘째부터 절삭), 놓은 자리 */
const side = (points: number[][], tool = 0, back = at(0, 0, 0), of: Partial<ShapeSide> = {}, first = MOVE_RAPID): ShapeSide => {
  const n = points.length - 1;
  return { scale: 1, tools: TOOLS.map((t, number) => ({ number, tool: t, key: String(number) })), ...of, moves: { count: n, kind: Uint8Array.from({ length: n }, (_, k) => (k ? MOVE_FEED : first)), points: Float64Array.from(points.flat()), tool: new Int32Array(n).fill(tool), flags: new Uint16Array(n), arc: new Int32Array(n).fill(-1), arcCenter: new Float64Array(0), arcPlane: new Uint8Array(0), arcSweep: new Float64Array(0), back } };
};
const BOX = { min: [-2, -2, 0], max: [42, 32, 12] };
const spec = gridFor(BOX, 24);
const top = (back = at(0, 0, 0)): ShapeSide => side([[-5, 14, 20], [-5, 14, 8], [45, 14, 8], [45, 20, 11.5], [-5, 20, 11.5]], 0, back);
/** 아래에서: w = −z, 폭 4의 홈 */
const low = (x = 0): ShapeSide => side([[12, -5, 20], [12, -5, -3], [12, 35, -3]], 0, at(x, 0, 0), { under: true });
/** 앞(−Y)에서: 축 Y가 위인 좌표(u = Z · v = X)의 −쪽 */
const front = (v = 0): ShapeSide => side([[6.5, -5, 20], [6.5, -5, -3], [6.5, 45, -3]], 0, at(0, v, 0), { under: true, across: 1 });
const across = [null, gridFor({ min: [0, -2, -2], max: [12, 42, 32] }, 24)] as const;
const goal = (x = 0, y = 0, z = 0): NonNullable<ShapeInput['goal']> => ({ m: at(x, y, z), own: false, whole: true });
/** 점의 수는 답의 꼴과 상관없어 덜 놓고(few), 다 놓은 것은 쪽마다 한 번 본다 */
const one: ShapeInput = { spec, tol: 0.05, sides: [top()], goal: goal(), few: true };
const two: ShapeInput = { ...one, sides: [top(), low()], flip: true };
const three: ShapeInput = { ...one, sides: [top(), low(), front()], flip: true, across };

const run = (input: ShapeInput, keep?: Keep): string => {
  const g = (input.across ? compareSides : input.flip ? compareFlip : compareShapes)(structuredClone(input), PART, keep);
  let r = g.next();
  while (!r.done) r = g.next();
  keep?.settle();
  const { result, grid, under, mesh } = r.value;
  return JSON.stringify([result, ...[grid, under].map((x) => x && [bits(x.h), bits(x.mark)]), mesh?.tiles.map((t) => bits(t.positions)), mesh?.rest.map((t) => bits(t.positions))]);
};
const bits = (a: ArrayBufferView): string => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
/** 마디에 찍은 선분의 수(점만 보는 셈은 세지 않는다) */
const stamps = (work: () => void): number => {
  const spy = vi.spyOn(HeightGrid.prototype, 'stampSegment');
  work();
  const n = spy.mock.calls.length;
  spy.mockRestore();
  return n;
};
afterEach(() => void vi.restoreAllMocks());

describe('간직한 물림으로 다시 견주기(604차)', () => {
  it('놓는 자리를 고치면 바뀌지 않은 쪽은 다시 깎지 않고, 답은 처음부터 셈한 것과 비트까지 같다', () => {
    const up = { ...one, goal: goal(0, 0, 1), spec: { ...spec, bottom: 1 } };
    const deep = { ...one, sides: [side([[-5, -5, 20], [-5, 14, 20], [-5, 14, 0.4], [45, 14, 0.4]], 0, at(0, 0, 0), {}, MOVE_FEED)] };
    const down = { ...one, goal: goal(0, 0, -1), spec: { ...spec, bottom: -1 } };
    /** 처음 견준 것, 차례로 고친 것들, 그때마다 깎아야 하는 물림의 수(위의 물림은 5번, 아래와 앞은 저마다 3번 가운데 소재에 닿는 것만 찍는다) */
    const cases: [string, ShapeInput, [string, ShapeInput, boolean][]][] = [
      ['위만', one, [['목표를 옆으로', { ...one, goal: goal(0.5, -0.3) }, false], ['목표를 위로', up, false], ['목표를 아래로', down, true], ['조금 더 아래로', { ...one, goal: goal(0, 0, -2), spec: { ...spec, bottom: -2 } }, false], ['되돌림', one, false], ['아래쪽을 더함', two, true]]],
      ['새 바닥보다 깊은 홈', deep, [['목표를 위로', { ...deep, goal: up.goal, spec: up.spec }, false]]],
      ['위와 아래', two, [['목표를 옆으로', { ...two, goal: goal(0.5) }, false], ['아래쪽만 옮김', { ...two, sides: [top(), low(0.7)] }, true], ['되돌림', two, false], ['차례를 바꿈', { ...two, sides: [low(), top()] }, false], ['위만 남김', one, false]]],
      ['점을 다 놓음', { ...two, few: false }, [['목표를 옆으로', { ...two, few: false, goal: goal(0.5) }, false]]],
      ['옆까지', three, [['앞쪽만 옮김', { ...three, sides: [top(), low(), front(0.4)] }, true], ['목표와 앞쪽을 함께', { ...three, goal: goal(0.4), sides: [top(), low(), front(0.4)] }, false]]],
    ];
    const off: string[] = [];
    /** 처음부터 셈한 답(되돌린 것은 앞의 것 그대로) */
    const known = new Map<ShapeInput, string>();
    const fresh = (input: ShapeInput): string => known.get(input) ?? (known.set(input, run(input)), known.get(input)!);
    for (const [name, first, edits] of cases) {
      const keep = new Keep(2 ** 26);
      const want = fresh(first);
      const all = 2 * stamps(() => void (run(first, keep) === want || off.push(`${name}: 처음`)));
      for (const [edit, input, cuts] of edits) {
        const want = fresh(input);
        let got = '';
        const n = stamps(() => (got = run(input, keep)));
        if (got !== want) off.push(`${name} ${edit}: 답이 다름`);
        if (n > 0 !== cuts || n >= all) off.push(`${name} ${edit}: ${n}번 찍음`);
      }
    }
    expect(off).toEqual([]);
  });

  it('길 · 날 · 허용치가 조금이라도 다르거나 급속이 소재를 지난 채 바닥이 달라지면 간직한 것을 쓰지 않는다', () => {
    const near = top();
    near.moves.points[8] = near.moves.points[8]! + 2 ** -40;
    const thin = { ...top(), tools: top().tools.map((t) => ({ ...t, tool: { ...t.tool, r: 1.9, flat: 1.9 } })) };
    const forms: [string, ShapeInput][] = [
      ['길', { ...one, sides: [near] }],
      ['날', { ...one, sides: [thin] }],
      ['놓은 자리', { ...one, sides: [top(at(2 ** -40, 0, 0))] }],
      ['허용치', { ...one, tol: 0.06 }],
    ];
    const off = forms.filter(([, input]) => {
      const keep = new Keep(2 ** 26);
      run(one, keep);
      let got = '';
      return !stamps(() => (got = run(input, keep))) || got !== run(input);
    });
    // 급속으로 내려가며 깎는다: 바닥 아래까지 간 깊이는 바닥에 달려 있다
    const dive = { ...one, sides: [side([[20, 14, 20], [20, 14, 0.5], [25, 14, 0.5]])] };
    const keep = new Keep(2 ** 26);
    run(dive, keep);
    const input = { ...dive, goal: goal(0, 0, 4), spec: { ...spec, bottom: 4 } };
    expect([off.map(([name]) => name), run(input, keep) === run(input), JSON.parse(run(input))[0].rapid[0]]).toEqual([[], true, [1, 0]]);
  });

  it('한도를 넘으면 오래된 것부터 버리고, 지금 것만으로도 넘으면 모두 버린다', () => {
    const keep = new Keep(2 ** 26);
    const asks = [0, 0.3, 0.6].map((x) => ({ ...two, few: false, sides: [top(), low(x)] }));
    for (const input of asks) run(input, keep);
    // 마지막 것은 남고 앞의 것은 버려진다
    keep.room = 260_000;
    expect([keep.settle(), stamps(() => void run(asks[2]!, keep)), stamps(() => void run(asks[0]!, keep)) > 0]).toEqual([true, 0, true]);
    keep.room = 1000;
    expect([keep.settle(), stamps(() => void run(asks[0]!)) === stamps(() => void run(asks[0]!, keep))]).toEqual([false, true]);
  });
});

describe('성긴 칸으로 먼저 견준 어림(606차)', () => {
  const fine = gridFor(BOX, 64);
  const part = { ...one, spec: fine };
  const both = { ...part, sides: [top(), low()], flip: true };
  const all = { ...both, sides: [top(), low(), front()], across: [null, gridFor({ min: [0, -2, -2], max: [12, 42, 32] }, 64)] as const };
  const ask = async (...asks: ShapeInput[]): Promise<ShapeReply[]> => {
    const said: ShapeReply[] = [];
    const job = shapeJob((m) => m.type !== 'progress' && said.push(m));
    await job({ stl: { arrayBuffer: async () => FILE.slice(0) } as unknown as Blob, turn: null });
    for (const a of asks) await job(structuredClone(a));
    return said.slice(1);
  };

  it('어림이 답에 앞서 한 번 오고, 답은 어림을 보내지 않은 것과 비트까지 같다. 어림의 부피는 답에 가깝고 칸은 네 배다', async () => {
    const off: string[] = [];
    for (const [name, ...inputs] of [['위', part, { ...part, goal: goal(0.6, 0.4) }], ['옆까지', { ...all, goal: goal(0.6, 0.4) }]] as [string, ...ShapeInput[]][]) {
      const plain = await ask(...inputs.map((x) => ({ ...x, keep: 2 ** 26 })));
      const said = await ask(...inputs.map((x) => ({ ...x, keep: 2 ** 26, ahead: true })));
      if (said.map((m) => m.type).join() !== inputs.map(() => 'rough,done').join()) off.push(`${name}: ${said.map((m) => m.type)}`);
      const flat = (m: ShapeReply): string => JSON.stringify(m, (_, v: unknown) => (ArrayBuffer.isView(v) ? bits(v) : v));
      for (const k of inputs.keys()) {
        const [a, b] = [said[2 * k] as ShapeRough, said[2 * k + 1] as ShapeDone];
        if (flat(b) !== flat(plain[k]!)) off.push(`${name} ${k}: 답이 다름`);
        const [x, y] = [a, b].map((m) => [m.result.more, m.result.less]) as [number[], number[]];
        if (Math.abs(a.cell / Math.max(fine.dx, fine.dy) - 4) > 0.2 || x.some((v, i) => Math.abs(v - y[i]!) > 0.1 * y[i]! + 20) || !a.mesh) off.push(`${name} ${k}: ${a.cell} ${x} ${y}`);
      }
    }
    expect(off).toEqual([]);
  });

  it('어림을 셈하다 메모리가 모자라면 어림 없이 답만 온다', async () => {
    // 격자의 높이를 담지 못하는 것처럼: 성긴 격자에서만 던진다
    const { nx } = coarser(part).spec;
    const run = HeightGrid.prototype.stampSegment;
    vi.spyOn(HeightGrid.prototype, 'stampSegment').mockImplementation(function (this: HeightGrid, ...a) {
      if (this.spec.nx === nx) throw new RangeError('Array buffer allocation failed');
      return run.apply(this, a);
    });
    expect((await ask({ ...part, ahead: true })).map((m) => m.type)).toEqual(['done']);
  });

  it('놓는 자리만 고치면 어림도 바뀌지 않은 물림을 다시 깎지 않고, 둘이 간직하는 것을 더해 한도를 지킨다', async () => {
    const { nx } = coarser(part).spec;
    const spy = vi.spyOn(HeightGrid.prototype, 'stampSegment');
    const cuts = (): number => spy.mock.contexts.filter((g) => (g as HeightGrid).spec.nx === nx).length;
    const job = shapeJob(() => {});
    await job({ stl: { arrayBuffer: async () => FILE.slice(0) } as unknown as Blob, turn: null });
    await job({ ...part, keep: 2 ** 26, ahead: true });
    const was = cuts();
    await job({ ...part, goal: goal(0.5), keep: 2 ** 26, ahead: true });
    expect([was > 0, cuts() === was]).toEqual([true, true]);
    const [alone, small] = [new Keep(2 ** 26), new Keep(2 ** 26)];
    run(part, alone);
    run(coarser(part), small);
    const least = (k: Keep): number => {
      let [lo, hi] = [0, 2 ** 26];
      while (hi - lo > 1000) {
        const mid = (k.room = Math.floor((lo + hi) / 2));
        const at = Object.assign(Object.create(Keep.prototype) as Keep, k);
        if (at.settle()) hi = mid;
        else lo = mid;
      }
      return hi;
    };
    const before = least(alone);
    alone.rough = small;
    expect(least(alone)).toBeGreaterThan(before + 1000);
  });
});

describe('워커가 요청을 받는 차례(604차)', () => {
  const blob = (): [Blob, () => number] => {
    let reads = 0;
    return [{ arrayBuffer: async () => (reads++, FILE.slice(0)) } as unknown as Blob, () => reads];
  };

  it('같은 파일이면 다시 읽지 않고, 다 담지 못하면 간직하지 않았다고 알린다', async () => {
    const said: ShapeReply[] = [];
    const job = shapeJob((m) => m.type !== 'progress' && said.push(m));
    const [stl, reads] = blob();
    await job({ stl, turn: null });
    await job({ ...one, keep: 2 ** 26 });
    await job({ stl: null, turn: null });
    await job({ ...one, goal: goal(0.5), keep: 2 ** 26 });
    await job({ ...one, keep: 1000 });
    await job(one);
    expect([said.map((m) => (m.type === 'done' ? m.kept : m.type)), reads()]).toEqual([['stl', true, 'stl', true, false, undefined], 1]);
    const [a, b] = [said[0], said[2]] as { look: unknown }[];
    expect(b!.look).toEqual(a!.look);
  });

  it('셈하는 사이에 그만두거나 새 요청이 오면 앞의 것을 stopped 하나로 끝내고, 그때까지 깎은 물림을 새 요청이 쓴다', async () => {
    // 진행을 알릴 때마다 쉬게 한다
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (clock += 100));
    const said: string[] = [];
    const wakes: (() => void)[] = [];
    const job = shapeJob((m) => m.type !== 'progress' && said.push(m.type), () => new Promise((r) => void wakes.push(r)));
    /** done이 끝나거나 ok가 참이 될 때까지 깨운다(그래도 아니면 거짓) */
    const go = async (done: Promise<void>, ok = (): boolean => false): Promise<boolean> => {
      let over = false;
      void done.then(() => (over = true));
      for (let k = 0; k < 5000; k++) {
        if (over || ok()) return true;
        for (const wake of wakes.splice(0)) wake();
        await Promise.resolve();
      }
      return false;
    };
    await job({ stl: blob()[0], turn: null });
    const ask = { ...two, keep: 2 ** 26 };
    // 그만두기
    const first = job(ask);
    await job(null);
    expect([await go(first), said]).toEqual([true, ['stl', 'stopped']]);
    // 위쪽을 다 깎고 아래쪽을 깎는 사이에 아래쪽을 옮긴 새 요청이 온다
    const spy = vi.spyOn(HeightGrid.prototype, 'stampSegment');
    const seen = (z: number): number => spy.mock.calls.filter((c) => c[5] === z).length;
    const second = job(ask);
    expect(await go(second, () => seen(-3) > 0)).toBe(true);
    const was = seen(8);
    const third = job({ ...ask, sides: [top(), low(0.4)] });
    expect([await go(third), await go(second)]).toEqual([true, true]);
    expect([said, was > 0, seen(8) === was]).toEqual([['stl', 'stopped', 'stopped', 'done'], true, true]);
    // 아무것도 하지 않을 때 그만두라고 하면 답하지 않는다
    await job(null);
    expect(said).toHaveLength(4);
  });
});
