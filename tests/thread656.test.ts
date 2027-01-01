/**
 * 656차: 관용 나사의 나사 밀링(src/craft-thread.ts · pipe-thread.ts) — 테이퍼의 쪽과 양 · 이어지는 원호 · 이송 · 지을 수 없는 까닭, 도면의 글, 뒤집어 물릴 때의 나사(craft-flip.ts). 답은 손셈이다.
 * 규격의 표에서 지은 무작위 나사를, 앱의 해석기를 쓰지 않고 실제로 파낸 모양으로 재어 견준 것은 README 656차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { readCallout } from '../src/callout';
import { makeCraft, type CraftCut, type CraftJob, type CraftPart } from '../src/craft';
import { checkCraft, type CraftDoc } from '../src/craft-check';
import { planFlip, seeFlip, turnJob, type FlipAsk } from '../src/craft-flip';
import { planHoles, type HoleJob } from '../src/craft-holes';
import { overOf, roundRoot, threadSteps, type PipeMill, type ThreadMill } from '../src/craft-thread';
import { writeCraft, type CraftDialect } from '../src/craft-write';
import { pipeRow } from '../src/pipe-thread';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const P = 25.4 / 19;
const PIPE: PipeMill = { kind: 'rc', gauge: 6, more: 3, cone: false, drop: 0, angle: 55, full: false, slant: false };
/** Rc1/4, 깊이 13, 곧은 밑구멍 11.5. 공구 ⌀9, 한 산짜리, 앞 끝에서 산까지 1 */
const RC: ThreadMill = { side: 'in', dia: 13.157, pitch: P, left: false, depth: 13, bare: 11.5, root: 13.157, floor: -20, spare: 1, up: true, shares: [1], rows: 1, tip: 1, teeth: 3, load: 0.03, neck: 6, reach: 25, made: true, from: 0 };
const BLANK = { floor: 0, down: 0, side: 0, leave: 0, under: 0, way: 'climb', enter: 'ramp', angle: 0, x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, q: 0, cycle: 'drill', top: null } as const;
const threadPart = (t: Partial<ThreadMill>, pipe: Partial<PipeMill> | null = {}, dia = 9): CraftPart => ({ ...BLANK, kind: 'thread', top: 0, tool: { call: '7', h: null, dia, spin: 4000, feed: 360, plunge: 300, name: 'Rc1/4' }, thread: { ...RC, ...t, ...(pipe ? { pipe: { ...PIPE, ...pipe } } : {}) } });
const jobOf = (...parts: CraftPart[]): CraftJob => ({ stock: { x: 100, y: 80, top: 0, bottom: -30 }, origin: 'center', safe: 50, gap: 2, clear: 3, mm: 1, parts });
function built(job: CraftJob, dialect: CraftDialect = 'haas', bend?: (c: CraftCut) => void) {
  const got = run(makeCraft(job));
  if (!got.ok) throw new Error(JSON.stringify(got.whys));
  bend?.(got.cuts.at(-1)!);
  const head = { dialect, inch: false, wcs: 'G54', cool: false };
  const made = writeCraft(job, got.cuts, head);
  const hei = dialect === 'heidenhain';
  const now = parseForView(hei ? 'a.h' : dialect === 'siemens' ? 'a.mpf' : 'a.nc', new TextEncoder().encode(made.text), hei ? undefined : { dialect, lathe: false }).nc as unknown as CraftDoc;
  const seen = run(checkCraft(job, got.cuts, made, head, now));
  return { text: made.text, cut: got.cuts.at(-1)!, cuts: got.cuts, seen, fact: seen.ok ? seen.facts.at(-1)!.thread! : seen.fault };
}
const r3 = (v: number): number => Number(v.toFixed(3)) + 0;
const whys = (t: Partial<ThreadMill>, pipe: Partial<PipeMill> = {}, dia = 9): string[] => ((r) => (r.ok ? [] : r.whys.map((w) => [w.text, ...w.at.map(r3)].join(' '))))(run(makeCraft(jobOf(threadPart(t, pipe, dia)))));

describe('테이퍼 관용 나사의 길', () => {
  it('깊어질수록 좁아지는 나선: 90도마다 반지름이 높이의 1/32씩 바뀌고, 이웃한 원호가 이어지며, 이송은 그 반지름의 것이다', () => {
    const { cut, fact } = built(jobOf(threadPart({})));
    const arcs = cut.steps.filter((s) => s.arc);
    // 가장 깊은 산 = −13 − P/2, 거기서 골 = 13.157 − 13.668 ÷ 16 = 12.3027 → R = (12.3027 − 9) ÷ 2
    expect([r3(arcs[0]!.x), r3(arcs[0]!.z + 1), r3((arcs[0]!.z + 1) * -1)]).toEqual([1.651, -13.668, 13.668]);
    const off: string[] = [];
    for (const [k, s] of arcs.slice(1, -1).entries()) {
      const was = arcs[k]!;
      const [r, want] = [Math.hypot(s.x, s.y), (13.157 + (s.z + 1) / 16 - 9) / 2];
      const [a, b] = [Math.hypot(was.x - s.arc!.cx, was.y - s.arc!.cy), Math.hypot(s.x - s.arc!.cx, s.y - s.arc!.cy)];
      // 날 끝의 빠르기 360: 좁은 쪽의 반지름에서 0.1까지 낮춘다
      const low = Math.hypot(was.x, was.y);
      if (Math.abs(r - want) > 1e-9 || Math.abs(a - b) > 1e-9 || r <= low || Math.abs(s.feed! - Math.floor((3600 * low) / (low + 4.5)) / 10) > 1e-9) off.push(`${k} ${r} ${want} ${s.feed}`);
    }
    expect([off, arcs.length]).toEqual([[], 2 + 4 * 11]);
    expect(fact).toEqual({ root: expect.closeTo(13.157, 2), gauge: expect.closeTo(13.157 - 6 / 16, 2), pitch: expect.closeTo(P, 3), left: false, depth: expect.closeTo(13, 2), speed: expect.closeTo(360, 0) });
  });
  it('위에서 아래로 깎아도, 왼나사여도, 나눠 깎아도, 어느 컨트롤러에서나 넓은 쪽은 위다', () => {
    const of = (t: Partial<ThreadMill>, pipe: Partial<PipeMill> = {}, d: CraftDialect = 'haas'): unknown => ((f) => (typeof f === 'string' ? f : [f.left, Number(f.root.toFixed(2)), Number(f.gauge!.toFixed(2))]))(built(jobOf(threadPart(t, pipe)), d).fact);
    expect([of({ up: false }), of({ left: true }), of({ shares: [0.3, 0.4, 0.3] }), of({ rows: 5, neck: 6.5 }, { slant: true, full: true }), of({ depth: 15 }, { drop: 2 }), ...(['siemens', 'heidenhain', 'linuxcnc', 'mach3', 'grbl'] as const).map((d) => of({}, {}, d))]).toEqual([1, 0].map((left) => [!left, 13.16, 12.78]).concat(Array.from({ length: 8 }, () => [false, 13.16, 12.78])));
  });
  it('산의 각 · 산이 놓인 꼴 · 밑구멍 · 깊이가 맞지 않으면 짓지 않고 수를 말한다', () => {
    expect([whys({}, { angle: 60 }), whys({ rows: 5 }), whys({ rows: 5 }, { kind: 'g', gauge: 0, more: 0, slant: true }), whys({ depth: 8 }), whys({ bare: 11 }), whys({ bare: 10.6 }, { full: true }), whys({ bare: 11.45, made: false }, { cone: true }), whys({ side: 'out', bare: 13.157, root: 11.445 }), whys({ neck: 7.5 }), whys({ depth: 24, bare: 11.6, floor: -40, reach: 40 })]).toEqual([
      ['mill-angle 60 55'],
      ['mill-upright 5'],
      ['mill-slant 5'],
      ['mill-hand 8 9'],
      // 안지름 13.157 − 1.2807 × 1.3368 = 11.445. 온 산형이면 13 ÷ 16만큼 더 가늘어도 된다
      ['mill-crest 11 11.445'],
      ['mill-thin 10.6 10.632'],
      ['mill-cone'],
      ['mill-male'],
      // 9 + 11.5 − 13.157 + P/2 ÷ 16
      ['mill-neck 7.5 7.385'],
      // 13.157 − 24 ÷ 16 = 11.657
      ['mill-shallow 11.6 11.657'],
    ]);
    expect([whys({ bare: 11 }, { full: true }), whys({ bare: 11.45 }, { cone: true })]).toEqual([[], []]);
  });
  it('테이퍼를 거꾸로 · 곧게 · 두 배로 내거나, 기준면을 1.5 낮게 잡거나, 55도와 60도를 섞으면 내지 않는다', () => {
    /** 테이퍼를 셈한 식이 틀렸다면 나올, 이어진 길 */
    const bent = (cone: object): unknown => ((f) => (typeof f === 'string' ? f : '냄'))(built(jobOf(threadPart({})), 'haas', (c) => void c.steps.splice(0, c.steps.length, ...threadSteps({ ...RC, pipe: PIPE }, { ...c.thread!, cone: { ...c.thread!.cone!, least: 0, ...cone } }, [[0, 0]], 2, 50, 1e-3))).fact);
    // 거꾸로는 기준 길이에서만 맞게, 기준면은 1.5 아래에서
    expect([bent({}), bent({ slope: -1 / 32, face: -6 }), bent({ slope: 0 }), bent({ slope: 1 / 16 }), bent({ face: -1.5 })]).toEqual(['냄', 'gauge', 'over', 'over', 'gauge']);
  });
  it('55도 산의 골과 표의 값, 기울지 않은 날이 더 파는 양', () => {
    // 규격의 안지름(표의 셋째 칸)과 손셈
    const minors = { '1/16': 6.561, '1/8': 8.566, '1/4': 11.445, '3/8': 14.95, '1/2': 18.631, '5/8': 20.587, '3/4': 24.117, '7/8': 27.877, '1': 30.291, '1-1/8': 34.939, '1-1/4': 38.952, '1-1/2': 44.845, '1-3/4': 50.788, '2': 56.656, '2-1/4': 62.752, '2-1/2': 72.226, '2-3/4': 78.576, '3': 84.926, '3-1/2': 97.372, '4': 110.072, '5': 135.472, '6': 160.872 };
    expect(Object.keys(minors).map((size) => ((r) => r3(r.dia - (1.280654 * 25.4) / r.tpi))(pipeRow({ kind: 'g', size })!))).toEqual(Object.values(minors).map((v) => expect.closeTo(v, 2)));
    expect([pipeRow({ kind: 'npt', size: '1/4' }), pipeRow({ kind: 'rc', size: '5/8' }), pipeRow({ kind: 'g', size: '5/8' })?.dia]).toEqual([null, null, 22.911]);
    // 끝의 둥근 반지름이 규격의 것이면 바깥지름, 뾰족하면 유효지름 + P ÷ (2 tan 27.5도)
    expect([r3(roundRoot(13.157, P, 0.137329 * P)), r3(roundRoot(13.157, P, 0))]).toEqual([13.157, r3(12.301 + P / 2 / Math.tan((27.5 * Math.PI) / 180))]);
    // 깊은 산에서는 골이 좁아 더 많이 판다
    const t = { ...RC, pipe: PIPE };
    expect(overOf(t, 9, 13)).toBeGreaterThan(overOf(t, 9));
  });
});

describe('도면의 관용 나사', () => {
  it('호칭 · 산 수 · 개수를 가른다. 4-PT1/8의 4는 크기가 아니고, 2-1/2 NPT는 2½인지 둘인지 모른다', () => {
    const say = (t: string): string => ((q) => `${q?.count ?? ''}|${q?.pipe?.kind ?? '?'} ${q?.pipe?.name}|${q?.pipe?.depth ?? ''}${q?.pipe?.thru ? '관통' : ''}|${q?.odd.join()}`)(readCallout(t));
    expect(['4-PT1/8', '2-Rc1/4 THRU', '⌀11 DP 20, PT 1/4 DP 14', '1-11.5 NPT', '1 1/4-11.5NPT', 'NPT 1/4-18 DP .5', '4X 1/8 NPT', '2-1/4 NPT', '2-1/2 NPT', '2-1/2-14 NPT', '2-1/2-8 NPT', 'G1/4A', '4-G1/8 ↧10', 'Rp1/2', '1/4 BSP', '1/8 NPTF'].map(say)).toEqual(['4|rc Rc1/8||', '2|rc Rc1/4|관통|', '|rc Rc1/4|14|', '|npt NPT1-11.5||', '|npt NPT1-1/4-11.5||', '|npt NPT1/4-18|0.5|', '4|npt NPT1/8||', '2|npt NPT1/4||', '|? 2-1/2 NPT||', '2|npt NPT1/2-14||', '|npt NPT2-1/2-8||', '|g G1/4||', '4|g G1/8|10|', '|rp Rp1/2||', '|? 1/4 BSP||', '|? 1/8 NPTF||']);
    // 앞 차수에 읽던 것은 그대로
    expect(['4-1/4-20 UNC', '1-8 UNC', '4-⌀9 THRU'].map((t) => ((q) => [q.count, q.thread?.name ?? q.dia, q.pipe])(readCallout(t)!))).toEqual([[4, '1/4-20 UNC', null], [null, '1-8 UNC', null], [4, 9, null]]);
  });
  it('구멍 묶음: 탭으로는 짓지 않고, 카운터보어의 바닥이 기준면이며, 첫 물림에서 뚫은 구멍에도 나사를 낸다', () => {
    const plan = (set: object, thread: object = {}): string[] => {
      const pipe = { kind: 'rc', gauge: 6, more: 3 } as const;
      const job: HoleJob = { top: 0, bottom: -24, over: 1, spare: 0.5, under: 30, mm: 1, sets: [{ spots: [[20, 20]], kind: 'tap', end: 'thru', dia: 11.5, depth: null, thread: { dia: 13.157, pitch: P, depth: 15, mill: true, pipe, ...thread }, bore: null, mark: null, ...set }], tools: { center: null, drills: [{ call: '1', h: null, dia: 11.5, spin: 1000, plunge: 100, point: 118, q: null }], mills: [13.2, 20].map((bore) => ({ call: '3', h: null, dia: bore, bore, spin: 800, plunge: 50, feed: 0, side: 0, down: 0, angle: 0 })), taps: [], tmills: [{ call: '2', h: null, dia: 13.157, spin: 4000, plunge: 300, pitch: P, left: false, root: 13.157, size: 9, rows: 1, tip: 1, teeth: 3, load: 0.03, neck: 6, reach: 30, shares: [1], up: true, name: 'Rc1/4', pipe: { kind: 'rc', angle: 55, full: false, slant: false } }] } };
      const p = planHoles(job);
      return p.ok ? p.ops.map((o) => `${o.role} ${o.part.hole ?? ''} ${o.part.thread ? `${o.part.thread.pipe!.drop} ${o.part.thread.made} ${o.part.thread.floor}` : ''}`) : p.whys.map((w) => [w.text, ...w.at.map(r3)].join(' '));
    };
    expect([plan({ bore: { dia: 20, depth: 2 } }), plan({ made: true }), plan({}, { mill: false }), plan({ made: true }, { mill: false, pipe: null }), plan({ bore: { dia: 13.2, depth: 2 } })]).toEqual([['drill  ', 'bore  ', 'tmill  2 false -54'], ['tmill seat 0 true -54'], ['pipe-tap'], ['made-tap'], [`bore-thread 13.2 ${r3(13.157 + P / 8)}`]]);
  });
});

describe('뒤집어 물려 내는 나사', () => {
  const drill = (x: number, y: number, dia = 11.5, floor = -40): CraftPart => ({ ...BLANK, kind: 'marks', tool: { call: '1', h: null, dia, spin: 1000, feed: 100, plunge: 100, cone: { point: 118, tip: 0 } }, floor, draw: { loops: [], islands: [], whole: true, tabs: null, stop: true, spots: [[x, y]] } });
  const at = (x: number, y: number, t: Partial<ThreadMill>, more: Partial<CraftPart> = {}): CraftPart => ({ ...threadPart({ floor: -60, spare: 0, ...t }), x, y, ...more });
  /** 30 두께의 판을 X 둘레로 넘겨 받침의 윗면을 Z0으로. 뒤의 나사는 둘째의 Z30에서 */
  function flip(front: CraftPart[], back: CraftPart[]): { left: boolean[]; text: string; whys: string[] } {
    const first = jobOf(...front);
    const ask: FlipAsk = { first, axis: 'x', zero: [-1, -1], on: 'stock', level: 'rest', thick: 30, safe: 80, hold: { 1: { way: 'none', grip: 0, under: 50 }, 2: { way: 'none', grip: 0, under: 50 } } };
    const got = planFlip(ask);
    if (!got.ok) throw new Error('planFlip');
    const next = turnJob(got.plan, back);
    if (!next.ok) throw new Error('turnJob');
    const [a, b] = [built(first), built(next.job)];
    if (!a.seen.ok || !b.seen.ok) throw new Error(`${JSON.stringify(a.fact)} ${JSON.stringify(b.fact)}`);
    const s = run(seeFlip(got.plan, { job: first, cuts: a.cuts, grid: a.seen.grid }, back, { job: next.job, cuts: b.cuts, grid: b.seen.grid }));
    return { left: [b.seen.facts.at(-1)!.thread!.left], text: b.text, whys: s.ok ? [] : s.whys.map((w) => [w.text, ...w.at.map(r3)].join(' ')) };
  }
  const rear = { top: 30, hole: 'seat' } as const;
  it('왼나사는 뒤집어도 왼나사이고, 자리만 뒤집힌다. 첫 물림에 그 지름의 구멍이 뒷면까지 나 있어야 한다', () => {
    const ok = flip([drill(10, 5)], [at(10, 5, { left: true }, rear)]);
    // 왼쪽 앞 귀에서: 10 + 50, 40 − 5
    expect([ok.left, ok.whys, ok.text.includes('G0 X60. Y35.'), ok.text.includes('WIDE END AT Z30')]).toEqual([[true], [], true, true]);
    expect([flip([drill(12, 5)], [at(10, 5, {}, rear)]).whys, flip([drill(10, 5, 11.2)], [at(10, 5, {}, rear)]).whys, flip([drill(10, 5, 11.5, -32)], [at(10, 5, {}, rear)]).whys]).toEqual([['axis 10 5 2'], ['pilot 10 5 11.2 11.5'], [`pilot-point 10 5 ${r3(-32 + 5.75 / Math.tan((59 * Math.PI) / 180))} -30`]]);
  });
  it('앞뒤에서 낸 두 나사가 한 구멍에서 만나면 까닭을 말하고, 떨어져 있으면 짓는다', () => {
    const both = (depth: number): string[] => flip([drill(10, 5), at(10, 5, { made: false, depth: 13 })], [at(10, 5, { depth }, rear)]).whys;
    // 앞: −13 − 3P/4, 뒤: −30 + 16 + 3P/4
    expect([both(13), both(16)]).toEqual([[], [`thread-meet 10 5 ${r3(-13 - 0.75 * P)} ${r3(-14 + 0.75 * P)}`]]);
  });
  it('바깥 나사에 들어가는 쪽은 함께 뒤집힌다', () => {
    const turn = (axis: 'x' | 'y', from: 0 | 1 | 2 | 3): number => {
      const got = planFlip({ first: jobOf(drill(0, 0)), axis, zero: [0, 0], on: 'stock', level: 'rest', thick: 30, safe: 80, hold: { 1: { way: 'none', grip: 0, under: 50 }, 2: { way: 'none', grip: 0, under: 50 } } });
      const next = got.ok && turnJob(got.plan, [threadPart({ from })]);
      return next && next.ok ? next.job.parts[0]!.thread!.from : NaN;
    };
    expect([([0, 1, 2, 3] as const).map((f) => turn('x', f)), ([0, 1, 2, 3] as const).map((f) => turn('y', f))]).toEqual([[0, 3, 2, 1], [2, 1, 0, 3]]);
  });
});
