/**
 * 646차: 가공 짓기 — 치수에서 지은 길과 글, 짓지 않는 까닭, 다시 읽은 것과 견주기. 답은 손셈이다.
 * 무작위로 지은 글을 따로 짠 작은 기계로 돌려 소재에 뿌린 점이 언제 얼마나 깎이는지 견준 것은 README 646차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { makeCraft, type CraftCut, type CraftJob, type CraftPart } from '../src/craft';
import { checkCraft, type CraftDoc } from '../src/craft-check';
import { CRAFT_DIALECTS, writeCraft, type CraftDialect, type CraftHead } from '../src/craft-write';
import { NcWriter } from '../src/nc-write';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const T1 = { call: '1', h: null, dia: 10, spin: 3000, feed: 600, plunge: 200 };
const T2 = { ...T1, call: '2', dia: 5, spin: 1200, plunge: 120 };
const base: CraftPart = { kind: 'face', tool: T1, top: null, floor: 0, down: 5, side: 6, leave: 0, under: 0, way: 'climb', enter: 'ramp', angle: 5, x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 1, start: 0, nx: 1, ny: 1, px: 0, py: 0, cycle: 'drill', q: 0 };
const pocket: CraftPart = { ...base, kind: 'pocket', x: 30, y: 40, w: 40, l: 30, r: 6, floor: -5 };
const jobOf = (parts: CraftPart[], more: Partial<CraftJob> = {}, top = 0): CraftJob => ({ stock: { x: 100, y: 80, top, bottom: -20 }, origin: 'corner', safe: 50, gap: 2, clear: 3, parts, ...more });
const headOf = (dialect: CraftDialect, more: Partial<CraftHead> = {}): CraftHead => ({ dialect, inch: false, wcs: 'G54', cool: false, ...more });
const cutsOf = (j: CraftJob): CraftCut[] => {
  const r = run(makeCraft(j));
  if (!r.ok) throw new Error(JSON.stringify(r.whys));
  return r.cuts;
};
const read = (text: string, { dialect }: CraftHead): CraftDoc => parseForView(dialect === 'heidenhain' ? 'a.h' : 'a.nc', new TextEncoder().encode(text), (dialect === 'heidenhain' ? {} : { dialect, lathe: false }) as never).nc as never;
/** 짓고, 적고, 다시 읽어 견준 답 */
function seen(j: CraftJob, head = headOf('fanuc'), asked = j): ReturnType<typeof run<ReturnType<typeof checkCraft> extends Generator<void, infer R> ? R : never>> {
  const cuts = cutsOf(j);
  const made = writeCraft(j, cuts, head);
  return run(checkCraft(asked, cuts, made, head, read(made.text, head)));
}
const lines = (j: CraftJob, head: CraftHead): string[] => writeCraft(j, cutsOf(j), head).text.trimEnd().split('\r\n');
const why = (parts: CraftPart[], more: Partial<CraftJob> = {}, top = 0): unknown => ((r) => (r.ok ? 'ok' : r.whys.map((w) => [w.part, w.text, ...w.at.map((x) => Math.round(x * 1e3) / 1e3)])))(run(makeCraft(jobOf(parts, more, top))));

describe('지은 길', () => {
  it('포켓의 마지막 겹은 넣은 폭에서 공구 반지름만큼 안쪽이고, 바닥과 층이 넣은 대로다', () => {
    const [c] = cutsOf(jobOf([{ ...pocket, floor: -12 }]));
    // 40 × 30을 지름 10으로: 가운데 길은 X 15 ~ 45, Y 30 ~ 50
    const flat = c!.steps.filter((s) => s.z === -12 && s.how === 2);
    const of = (k: 'x' | 'y'): number[] => ((l) => [Math.min(...l), Math.max(...l)].map((v) => Math.round(v * 1e6) / 1e6))(flat.map((s) => s[k]));
    expect([of('x'), of('y'), c!.layers, c!.deep, [...new Set(c!.steps.filter((s) => s.how === 2).map((s) => s.z))]]).toEqual([[15, 45], [30, 50], 3, 4, [-4, -8, -12]]);
  });
  it('옆 폭이 지름의 0.71배를 넘어도 귀와 귀 사이에 섬이 남지 않는다: 귀가 뾰족한 겹의 사이를 그만큼 줄인다', () => {
    const j = jobOf([{ ...pocket, x: 50, y: 40, w: 70, l: 70, r: 5, side: 9 }]);
    const [c] = cutsOf(j);
    // 귀에서 먹는 두께가 9를 넘지 않게 겹의 사이를 9 ÷ √2로. 가운데 고리(반폭 4)부터 마지막 겹(반폭 30)까지 26을 다섯으로 나눈다
    expect([c!.rings, c!.over <= 9, seen(j).ok]).toEqual([6, true, true]);
    // 겹 하나를 빼면 다시 읽을 때 찾는다
    const without = { ...c!, steps: c!.steps.filter((_, k, l) => !(k > l.length - 20 && k < l.length - 14)) };
    const made = writeCraft(j, [without], headOf('fanuc'));
    expect(run(checkCraft(j, [without], made, headOf('fanuc'), read(made.text, headOf('fanuc'))))).toMatchObject({ ok: false, fault: 'island', part: 0 });
  });
  it('바깥 둘레는 소재 밖에서 내려가 소재의 귀에서부터 넣은 폭 안으로 들어온다', () => {
    const [c] = cutsOf(jobOf([{ ...base, kind: 'boss', x: 50, y: 40, w: 60, l: 40, r: 0, floor: -5, side: 6 }]));
    // 귀에서 귀까지 √(20² + 20²) = 28.28. 첫 겹이 6까지 먹으므로 남은 22.28을 넷으로
    expect([c!.rings, Math.round(c!.over * 1e3) / 1e3]).toEqual([5, 5.571]);
    const down = c!.steps.filter((s) => s.how === 1);
    // 내려가는 자리는 소재(0 ~ 100 × 0 ~ 80)에서 반지름 5와 여유 3만큼 떨어져 있다
    expect(down.every((s) => Math.max(-s.x, s.x - 100, -s.y, s.y - 80) > 8 - 1e-6)).toBe(true);
  });
  it('윗면은 줄의 처음과 끝이 소재 밖이고, 하향이면 깎지 않은 쪽이 가는 쪽의 오른쪽이다', () => {
    const go = (way: CraftPart['way']): [number, number][] => cutsOf(jobOf([{ ...base, way }], {}, 1))[0]!.steps.filter((s) => s.how === 2).map((s) => [s.x, Math.round(s.y * 1e3) / 1e3]);
    const [climb, up, zig] = [go('climb'), go('up'), go('zig')];
    expect([climb[0]![0], up[0]![0], zig.length > climb.length]).toEqual([-8, 108, true]);
    // 두 쪽 모두 아래 줄(Y 작은 데)부터: −X로 가면 위쪽이 오른쪽이다
    expect([climb[0]![1] < climb[1]![1], up[0]![1] < up[1]![1], Math.abs(climb.at(-1)![1] - 75.2) < 1e-9]).toEqual([true, true, true]);
  });
  it('다음 가공은 앞의 가공이 깎은 높이에서 시작한다: 윗면을 깎기 전이면 소재의 윗면부터', () => {
    const tops = (parts: CraftPart[]): number[] => cutsOf(jobOf(parts, {}, 2)).map((c) => c.top);
    expect([tops([base, pocket, { ...base, kind: 'round', x: 30, y: 40, w: 20, floor: -9 }]), tops([pocket, base])]).toEqual([[2, 0, -5], [2, 2]]);
    // 포켓 밖으로 나가는 둥근 포켓은 포켓의 바닥에서 시작할 수 없다
    expect(tops([base, pocket, { ...base, kind: 'round', x: 45, y: 40, w: 20, floor: -9 }])).toEqual([2, 0, 0]);
  });
});

it('짓지 않는 까닭을 수와 함께 말한다', () => {
  expect([
    why([{ ...pocket, r: 3 }]),
    why([{ ...pocket, l: 9, r: 4.5 }]),
    why([{ ...pocket, l: 14, r: 7, enter: 'helix' }]),
    why([{ ...base, kind: 'round', x: 30, y: 40, w: 14, floor: -3 }]),
    why([base, { ...pocket, top: 0 }], {}, 2),
    why([{ ...pocket, top: 0 }], {}, 2),
    why([pocket], { safe: 0 }),
    why([{ ...pocket, floor: 0 }]),
    why([{ ...base, kind: 'disc', x: 50, y: 40, w: 90, floor: -3 }]),
    why([{ ...base, kind: 'bolt', tool: T2, x: 50, y: 40, w: 90, n: 4, floor: -8 }]),
    why([{ ...base, kind: 'bolt', tool: T2, x: 50, y: 40, w: 10, n: 8, floor: -8 }]),
    why([{ ...pocket, side: 11 }]),
    why([{ ...pocket, r: 16 }]),
    why([pocket, { ...base, tool: { ...T1, dia: 8 } }]),
    why([{ ...pocket, tool: { ...T1, h: 2 } }, { ...base, kind: 'bolt', tool: T2, x: 50, y: 40, w: 20, floor: -8 }]),
    why([pocket], { gap: 60 }),
  ]).toEqual([
    [[0, 'corner', 3, 5, 0.828]],
    [[0, 'thick', 9, 10]],
    [[0, 'helix', 14, 15]],
    [[0, 'ramp', 14, 15]],
    'ok',
    [[0, 'buried', 0, 2]],
    [[-1, 'safe', 0, 0], [0, 'near', 2, 0]],
    [[0, 'nothing', 0, 0]],
    [[0, 'out']],
    [[0, 'hole-out', 2, 50, 85]],
    [[0, 'hole-lap', 3.827, 5]],
    [[0, 'side', 11, 10]],
    [[0, 'radius', 16, 15]],
    [[1, 'tool', 10, 8], [1, 'nothing', 0, 0]],
    [[1, 'length', 2]],
    [[0, 'near', 60, 50]],
  ]);
});

describe('컨트롤러마다의 글', () => {
  const holes: CraftPart = { ...base, kind: 'grid', tool: T2, x: 10, y: 10, nx: 2, ny: 1, px: 20, floor: -15, cycle: 'peck', q: 3 };
  it.each<[CraftDialect, string[]]>([
    ['fanuc', ['T2 M6 (T2 D5 DRILL)', 'G43 H2 Z50.', 'G98 G83 X10. Y10. Z-15. R2. Q3. F120.', 'X30. Y10.', 'G80', 'G91 G28 Z0.']],
    ['siemens', ['T2 ; D5 DRILL', 'M6', 'G0 Z50 D1', 'F120', 'MCALL CYCLE83(50,0,2,-15,,,3,0,0,0,1,1)', 'X10 Y10', 'X30 Y10', 'MCALL', 'SUPA G0 Z0 D0']],
    ['heidenhain', ['Q202=+3 ;PLUNGING DEPTH ~', 'Q201=-15 ;DEPTH ~', 'Q206=+120 ;FEED RATE FOR PLNGNG ~']],
    ['linuxcnc', ['G91.1', 'G53 G0 Z0.', 'G98 G83 X10. Y10. Z-15. R2. Q3. F120.']],
  ])('%s: 구멍은 사이클로 적고, 다시 읽은 자리와 깊이가 넣은 값이다', (dialect, want) => {
    const j = jobOf([pocket, holes]);
    const text = lines(j, headOf(dialect)).map((l) => l.trim());
    expect([want.filter((w) => !text.includes(w)), seen(j, headOf(dialect))]).toEqual([[], expect.objectContaining({ ok: true })]);
  });
  it('일곱 컨트롤러와 인치에서 다시 읽어 잰 치수가 넣은 치수다. 인치의 Heidenhain은 이송을 0.1 inch/min으로 적는다', () => {
    const j = jobOf([base, pocket, { ...base, kind: 'round', x: 75, y: 40, w: 30, floor: -8, enter: 'helix' }, { ...base, kind: 'boss', x: 50, y: 40, w: 90, l: 70, r: 5, floor: -10, leave: 0.2 }], {}, 1);
    const sizes = CRAFT_DIALECTS.map((d) => ((r) => (r.ok ? r.facts.map((f) => [...f.size, f.floor].map((v) => Math.round(v * 100) / 100).join(' ')) : r))(seen(j, headOf(d))));
    expect(new Set(sizes.map((s) => JSON.stringify(s)))).toEqual(new Set([JSON.stringify(['100 80 0', '40 30 -5', '30 30 -8', '90.4 70.4 -10'])]));
    const inch: CraftJob = { stock: { x: 4, y: 3, top: 0, bottom: -1 }, origin: 'center', safe: 2, gap: 0.1, clear: 0.1, parts: [{ ...pocket, tool: { ...T1, dia: 0.5, feed: 20, plunge: 5 }, x: 0, y: 0, w: 2, l: 1.5, r: 0.25, floor: -0.25, down: 0.125, side: 0.25 }] };
    expect([seen(inch, headOf('heidenhain', { inch: true })).ok, seen(inch, headOf('haas', { inch: true })).ok, lines(inch, headOf('heidenhain', { inch: true })).some((l) => l.endsWith(' F200')), new NcWriter(true, false, true).f(5), new NcWriter(false, false, true).f(5)]).toEqual([true, true, true, ' F50', ' F5.']);
  });
  it('이어지는 가공의 공구가 같으면 갈지 않고, 가공 사이는 안전 높이로 건너간다. GRBL은 구멍을 풀어 적는다', () => {
    const j = jobOf([pocket, { ...base, kind: 'round', x: 75, y: 40, w: 30, floor: -4 }, holes]);
    const text = lines(j, headOf('haas'));
    expect([text.filter((l) => l.includes(' M6 ')).length, text[text.indexOf('(2 ROUND POCKET Z-4)') - 1]]).toEqual([2, 'G0 Z50.']);
    const drill = lines(jobOf([{ ...holes, nx: 1 }]), headOf('grbl'));
    // R2에서 3씩: Z-1, -4, … 나왔다가 깎은 바닥의 2 위까지 급속으로
    expect([drill.filter((l) => l.startsWith('G1 ')).map((l) => l.split(' ')[1]), drill.filter((l) => l.startsWith('G0 Z')).slice(0, 4), seen(jobOf([{ ...holes, nx: 1 }]), headOf('grbl')).ok]).toEqual([['Z-1.', 'Z-4.', 'Z-7.', 'Z-10.', 'Z-13.', 'Z-15.'], ['G0 Z50.', 'G0 Z2.', 'G0 Z2.', 'G0 Z1.'], true]);
  });
});

it('다시 읽은 길이 넣은 치수와 다르면 무엇이 다른지 말하고 내지 않는다', () => {
  const j = jobOf([pocket]);
  const other = (patch: Partial<CraftPart>, stock: Partial<CraftJob['stock']> = {}): unknown => ((r) => (r.ok ? 'ok' : r.fault))(seen(j, headOf('fanuc'), { ...j, stock: { ...j.stock, ...stock }, parts: [{ ...pocket, ...patch }] }));
  // 0.01 mm보다 큰 어긋남은 모두 잡는다
  expect([other({}), other({ w: 39.97 }), other({ w: 40.03 }), other({ x: 30.02 }), other({ floor: -5.02 }), other({ down: 4.9 }), other({ turn: 0.1 }), other({}, { top: 3 })]).toEqual(['ok', 'over', 'left', 'over', 'deep', 'step', 'over', 'rapid']);
  // 한 줄이라도 바뀌면 길이 다르다
  const cuts = cutsOf(j);
  const made = writeCraft(j, cuts, headOf('fanuc'));
  const spoil = (from: RegExp, to: string): unknown => ((r) => (r.ok ? 'ok' : r.fault))(run(checkCraft(j, cuts, made, headOf('fanuc'), read(made.text.replace(from, to), headOf('fanuc')))));
  // 648차: Sinumerik의 날 번호 D
  const sie = headOf('siemens');
  const s = writeCraft(j, cuts, sie);
  expect([s.text, s.text.replace('Z50 D1', 'Z50 D2')].map((t) => ((r) => (r.ok ? 'ok' : r.fault))(run(checkCraft(j, cuts, s, sie, read(t, sie)))))).toEqual(['ok', 'state']);
  expect([spoil(/S3000/, 'S300'), spoil(/H1 /, 'H2 '), spoil(/G21/, 'G20'), spoil(/G3 /, 'G2 '), spoil(/F600\./, 'F60.')]).toEqual(['state', 'warn', 'read', 'path', 'state']);
});
