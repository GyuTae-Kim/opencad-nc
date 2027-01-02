/**
 * 655차: 나사 밀링(src/craft-thread.ts · craft-thread-check.ts) — 도는 쪽 · 나선의 반지름과 높이 · 공구 가운데의 이송 · 지을 수 없는 까닭, 그리고 길이 나사와 다르면 다시 읽는 확인이 잡는가. 답은 손셈이다.
 * 표에서 지은 무작위 나사를, 앱의 해석기를 쓰지 않고 실제로 파낸 모양으로 재어 견준 것은 README 655차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { makeCraft, type CraftCut, type CraftJob, type CraftPart } from '../src/craft';
import { checkCraft, type CraftDoc } from '../src/craft-check';
import { planHoles, type HoleJob } from '../src/craft-holes';
import { overOf, rootFor, type ThreadMill } from '../src/craft-thread';
import { writeCraft, type CraftDialect } from '../src/craft-write';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
/** M36 × 4, 깊이 23, 밑구멍 32. 공구 ⌀20, 한 산짜리, 앞 끝에서 산까지 2 */
const M36: ThreadMill = { side: 'in', dia: 36, pitch: 4, left: false, depth: 23, bare: 32, root: 36, floor: -29, spare: 1, up: true, shares: [1], rows: 1, tip: 2, teeth: 4, load: 0.05, neck: 15, reach: 28, made: true, from: 0 };
const BLANK = { floor: 0, down: 0, side: 0, leave: 0, under: 0, way: 'climb', enter: 'ramp', angle: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, q: 0, cycle: 'drill' } as const;
function jobOf(t: Partial<ThreadMill>, dia = 20, before: CraftPart[] = []): CraftJob {
  const thread = { ...M36, ...t };
  return { stock: { x: 100, y: 80, top: 0, bottom: -40 }, origin: 'center', safe: 50, gap: 2, clear: 3, mm: 1, parts: [...before, { ...BLANK, kind: 'thread', top: 0, x: 5, y: -3, tool: { call: '7', h: null, dia, spin: 2000, feed: 400, plunge: 300, name: 'M36X4' }, thread }] };
}
function built(job: CraftJob, dialect: CraftDialect = 'haas', bend?: (c: CraftCut) => void): { lines: string[]; cut: CraftCut; seen: ReturnType<typeof look> } {
  const got = run(makeCraft(job));
  if (!got.ok) throw new Error(JSON.stringify(got.whys));
  bend?.(got.cuts.at(-1)!);
  const head = { dialect, inch: false, wcs: 'G54', cool: false };
  const made = writeCraft(job, got.cuts, head);
  const hei = dialect === 'heidenhain';
  const now = parseForView(hei ? 'a.h' : dialect === 'siemens' ? 'a.mpf' : 'a.nc', new TextEncoder().encode(made.text), hei ? undefined : { dialect, lathe: false }).nc as unknown as CraftDoc;
  const at = made.blocks.at(-1)!;
  return { lines: made.text.split('\r\n').slice(at.from + 2, at.to), cut: got.cuts.at(-1)!, seen: look(job, got.cuts, made, head, now) };
}
const look = (...a: Parameters<typeof checkCraft>): string | object => ((r) => (r.ok ? r.facts.at(-1)!.thread! : r.fault))(run(checkCraft(...a)));
const whys = (job: CraftJob): string[] => ((r) => (r.ok ? [] : r.whys.map((w) => [w.text, ...w.at.map((v) => Number(v.toFixed(3)))].join(' '))))(run(makeCraft(job)));

describe('나사 밀링의 길', () => {
  it('도는 쪽: 아래에서 위로 오르는 오른나사와 위에서 아래로 내리는 왼나사는 G3, 나머지 둘은 G2. 바깥의 들어가는 사분원은 나선과 반대다', () => {
    const turns = (t: Partial<ThreadMill>): string => [...new Set(built(jobOf(t)).lines.flatMap((l) => /^G[23](?= )/.exec(l) ?? []))].join(' ');
    const out = { side: 'out', bare: 36, root: 31.67, floor: -35, neck: 14 } as const;
    expect([turns({}), turns({ left: true }), turns({ up: false }), turns({ left: true, up: false }), turns(out), turns({ ...out, left: true })]).toEqual(['G3', 'G2', 'G2', 'G3', 'G2 G3', 'G3 G2']);
  });
  it('안 나사: 구멍의 가운데에서 반원으로 접하며 들어가는 동안에도 피치의 1/4을 오르고, 이송은 공구 가운데의 빠르기로 줄여 적는다', () => {
    const { lines, cut, seen } = built(jobOf({}));
    // R = (36 − 20) ÷ 2 = 8. 가장 깊은 산 = −23 − 2 = −25, 공구 끝 = −25 − 1 − 2. V = 0.05 × 4 × 2000 = 400 → 400 × 8 ÷ 18, 들어갈 때 400 × 4 ÷ 14
    expect(lines.slice(0, 5)).toEqual(['G0 Z2.', 'G1 Z-28. F300.', 'G3 X13. Y-3. Z-27. I4. J0. F114.2', 'G3 X-3. Y-3. Z-25. I-8. J0. F177.7', 'G3 X13. Y-3. Z-23. I8. J0. F177.7']);
    // 23 ÷ 4 + 1 = 6.75바퀴 → 7바퀴. 나와서 가운데에서 올린다
    expect([lines.filter((l) => l.includes('F177.7')).length, lines.slice(-2)]).toEqual([14, ['G3 X5. Y-3. Z2. I-4. J0. F114.2', 'G0 Z50.']]);
    expect([cut.low, seen]).toEqual([-28, { root: 36, pitch: expect.closeTo(4, 9), left: false, depth: 23, speed: expect.closeTo(400, 0) }]);
  });
  it('여러 산짜리는 산의 수 × 피치씩 건너뛴다. 나눠 깎아도 높이는 같다', () => {
    const { cut, lines } = built(jobOf({ rows: 3, shares: [0.75, 0.25] }));
    expect([cut.thread!.turns, cut.thread!.blocks, cut.thread!.passes.map((p) => p.r)]).toEqual([1, 3, [7.5, 8]]);
    // 12씩: −27 · −15 · −3에서 한 바퀴. 두 번 모두
    expect(lines.filter((l) => /^G3 X1(?:2\.5|3\.) Y-3\. Z/.test(l)).map((l) => /Z(\S+)/.exec(l)![1]).filter((z) => ['-27.', '-15.', '-3.'].includes(z!))).toEqual(['-27.', '-15.', '-3.', '-27.', '-15.', '-3.']);
  });
  it('661차: 구멍에 꼭 끼는 굵은 공구를 인치로 적어도 다시 읽는 확인이 스스로 막지 않는다', () => {
    // 0.5-28, 공구 0.4179: 가운데의 반지름 0.0411, V = 0.7874 → 0.7874 × 0.0411 ÷ 0.25005 = 0.1294. 끝자리에서 낮춘 0.12는 날 끝에서 0.73이다
    const t: ThreadMill = { ...M36, dia: 0.5, pitch: 1 / 28, depth: 0.8192, bare: 0.4643, root: 0.5, floor: -0.8836, spare: 0.0197, rows: 8, tip: 0.0179, teeth: 1, load: 0.02 / 25.4, neck: 0.3058, reach: 1.0607, made: false };
    const job: CraftJob = { stock: { x: 4, y: 3, top: 0, bottom: -1.5 }, origin: 'corner', safe: 2, gap: 0.08, clear: 0.12, mm: 25.4, parts: [{ ...BLANK, kind: 'round', top: 0, x: 2, y: 1.5, w: 0.4643, floor: -0.8836, down: 0.3, side: 0.1, angle: 3, tool: { call: '1', h: null, dia: 0.25, spin: 2000, feed: 10, plunge: 5 } }, { ...BLANK, kind: 'thread', top: 0, x: 2, y: 1.5, tool: { call: '2', h: null, dia: 0.4179, spin: 1000, feed: 0.7874, plunge: 7, name: '1/2-28' }, thread: t }] };
    const got = run(makeCraft(job));
    if (!got.ok) throw new Error(JSON.stringify(got.whys));
    const head = { dialect: 'haas', inch: true, wcs: 'G54', cool: false } as const;
    const made = writeCraft(job, got.cuts, head);
    expect(made.text).toContain(' F0.12\r\n');
    expect(look(job, got.cuts, made, head, parseForView('a.nc', new TextEncoder().encode(made.text), { dialect: 'haas', lathe: false }).nc as unknown as CraftDoc)).toMatchObject({ root: expect.closeTo(0.5, 3) as number });
  });
  it('어느 컨트롤러에서나 같은 나사가 된다', () => {
    expect((['fanuc', 'siemens', 'heidenhain', 'linuxcnc', 'mach3', 'grbl'] as const).map((d) => (built(jobOf({ left: true }), d).seen as { left?: boolean }).left)).toEqual([true, true, true, true, true, true]);
  });
  it('공구가 부러지거나 부품을 치는 값이면 짓지 않고 무엇이 얼마인지 말한다', () => {
    expect([whys(jobOf({ bare: 31.5 })), whys(jobOf({}, 31.9)), whys(jobOf({ depth: 24 })), whys(jobOf({ neck: null })), whys(jobOf({ neck: 16 })), whys(jobOf({ reach: 27.9 })), whys(jobOf({ shares: [0.5, 0.4] })), whys(jobOf({ root: 35.9 }))]).toEqual([['mill-thin 31.5 31.67'], ['mill-fit 31.9 32'], ['mill-floor -29 -29 1', 'mill-reach 29 28'], ['mill-neck-none 28 4'], ['mill-neck 16 16'], ['mill-reach 28 27.9'], ['mill-share 90'], ['mill-root 35.9 36 36.866']]);
    // 바깥: 기둥이 바깥지름보다 굵으면 너트가 들지 않는다
    expect(whys(jobOf({ side: 'out', bare: 36.2, root: 31.67, floor: -35 }))).toEqual(['mill-boss 36.2 35 36']);
  });
  it('길을 지은 셈이 틀리면 다시 읽는 확인이 잡는다', () => {
    const bent = (f: (s: CraftCut['steps']) => void, t: Partial<ThreadMill> = {}): unknown => built(jobOf(t), 'haas', (c) => f(c.steps)).seen;
    const arcs = (s: CraftCut['steps']): CraftCut['steps'] => s.filter((q) => q.arc);
    expect([
      // 왼나사로 · 들어가는 동안 Z가 멈춤 · 날 끝의 빠르기로 · 급속으로 빠짐 · 더 깊이 · 골을 넓게 · 둘째 횟수의 높이
      bent((s) => arcs(s).forEach((q) => ((q.y = -6 - q.y), (q.arc = { cx: q.arc!.cx, cy: -6 - q.arc!.cy, sweep: -q.arc!.sweep })))),
      bent((s) => void (s[0]!.z = s[1]!.z), { floor: -40 }),
      bent((s) => arcs(s).forEach((q) => (q.feed = 400))),
      bent((s) => void s.splice(-3)),
      bent((s) => s.forEach((q) => (q.z -= 4))),
      bent((s) => s.slice(s.length / 2).forEach((q) => (q.z += 1)), { shares: [0.5, 0.5], floor: -40 }),
    ]).toEqual(['helix', 'helix', 'pace', 'rapid', 'deep', 'helix']);
  });
  it('앞의 가공이 걷지 않은 살에 들면 내지 않는다', () => {
    const drill: CraftPart = { ...BLANK, kind: 'round', top: null, x: 5, y: -3, w: 32, floor: -29, down: 10, side: 8, enter: 'helix', angle: 3, tool: { call: '1', h: null, dia: 12, spin: 2000, feed: 400, plunge: 200 } };
    expect([built(jobOf({ made: false })).seen, built(jobOf({ made: false }, 20, [drill])).seen]).toEqual(['solid', expect.objectContaining({ left: false })]);
  });
  it('골의 지름과, 날이 나선을 따라 기울지 않아 더 파는 양', () => {
    expect([rootFor('in', 36, 4, 0.5), rootFor('out', 30, 2, 0.5), rootFor('out', 30, 2, 0.25)].map((v) => Number(v.toFixed(4)))).toEqual([36, 27.8349, 27.4019]);
    // 잘게 대어 본 것: 각 q만큼 비킨 날이 유효지름의 자리에서 얼마나 넓고 높은가
    const near = (d: number): number => {
      const [r, at] = [18 - d / 2, (36 - 0.6495190528 * 4) / 2];
      let most = 0;
      for (let q = 0; q < 1; q += 1e-4) most = Math.max(most, (at - r - Math.sqrt(at * at + r * r - 2 * at * r * Math.cos(q))) * Math.tan(Math.PI / 6) + (4 * q) / (2 * Math.PI));
      return most;
    };
    for (const d of [12, 20, 30]) expect(overOf(M36, d)).toBeCloseTo(near(d), 6);
    expect(overOf(M36, 30)).toBeGreaterThan(overOf(M36, 20));
  });
});
it('구멍 묶음: 왼나사는 탭으로 짓지 않고, 나사 밀의 끝까지 드릴이 모자라면 짓지 않는다', () => {
  const plan = (thread: object, depth: number | null = null): string[] => {
    const job: HoleJob = { top: 0, bottom: -20, over: 1, spare: 0.5, under: 30, mm: 1, sets: [{ spots: [[20, 20]], kind: 'tap', end: 'blind', dia: 6.8, depth, thread: { dia: 8, pitch: 1.25, depth: 12, ...thread }, bore: null, mark: null }], tools: { center: null, drills: [{ call: '1', h: null, dia: 6.8, spin: 1000, plunge: 100, point: 118, q: null }], mills: [], taps: [], tmills: [{ call: '2', h: null, dia: 8, spin: 4000, plunge: 300, pitch: 1.25, left: false, root: 8, size: 6, rows: 1, tip: 0.7, teeth: 3, load: 0.03, neck: 4.5, reach: 25, shares: [1], up: true, name: 'M8X1.25' }] } };
    const p = planHoles(job);
    return p.ok ? p.ops.map((o) => `${o.role} ${o.part.thread?.floor.toFixed(4) ?? o.part.floor.toFixed(4)}`) : p.whys.map((w) => [w.text, ...w.at.map((v) => v.toFixed(4))].join(' '));
  };
  // 나사 밀의 끝 = 12 + 0.9375 + 0.7 = 13.6375, 드릴의 온 지름 = 14.1375
  expect([plan({ left: true }), plan({ mill: true }), plan({ mill: true }, 14)]).toEqual([expect.arrayContaining(['left-tap']), ['drill -16.1804', 'tmill -14.1375'], ['mill-short 14.0000 14.1375']]);
});
