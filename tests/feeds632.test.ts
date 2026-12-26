/**
 * 632차: 깎는 양에 맞춰 F만 고쳐 쓰기(src/feeds.ts)와, 길의 토막마다 무는 양(src/sim/bite.ts). 답은 모두 손셈이다.
 * 무작위 프로그램을 따로 짠 해석기와 따로 센 부피로 견준 것은 README 632차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { makeFeeds, planFeeds, sameButFeed, type FeedAsk, type FeedLimit } from '../src/feeds';
import { measureBites, type Bites } from '../src/sim/bite';
import { gridFor } from '../src/sim/grid';
import { SimRunner } from '../src/sim/runner';

const enc = new TextEncoder();
const dec = new TextDecoder();
const run = <T>(g: Generator<unknown, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const read = (t: string | Uint8Array, dialect: string) => parseForView('a.nc', typeof t === 'string' ? enc.encode(t) : t.slice(), { steps: true, dialect } as never).nc!;
type Nc = ReturnType<typeof read>;
const flat = (diameter: number, kind = 'flat') => ({ kind, diameter, corner: 0, angle: 118 }) as never;
/** 소재 80 × 40 × 20(윗면 Z0). T1 = 지름 10, 칸 0.5 */
const input = (nc: Nc, tool = flat(10)) => ({ moves: { ...nc.moves, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep } as never, grid: gridFor({ min: [0, 0, -20], max: [80, 40, 0] } as never, 160), tools: [{ number: 1, tool }], defaultTool: flat(8) });

const H = '%\nO1\nG21 G90 G17 G94 G40\nT1 M6\nS3000 M3\n';
const E = 'G0 Z50.\nM30\n%\n';
const limit = (min: number | null, max: number | null = null, air: number | null = null): ReadonlyMap<number, FeedLimit> => new Map([[1, { min, max, air }]]);
const ASK: FeedAsk = { over: false, base: 'usual', chip: true, step: 0.25, lead: 3, limits: limit(200), guessed: false, skip: new Map(), mm: 1 };
function fed(text: string, ask: Partial<FeedAsk> = {}, dialect = 'fanuc', spoil: (t: string) => string = (t) => t): { text: string; said: string; kept: string[] } {
  const nc = read(text, dialect) as never as Parameters<typeof planFeeds>[0] & Nc;
  const b = run(measureBites(input(nc)));
  const a = { ...ASK, ...ask };
  const plan = run(planFeeds(nc, b, a));
  if ('ok' in plan) return { text: '', said: plan.whys[0]!.text, kept: [] };
  const kept = [...plan.kept].map(([k, v]) => `${k} ${v.count}`);
  const r = run(makeFeeds(nc, enc.encode(text), plan));
  if (!r.ok) return { text: '', said: r.whys[0]!.text, kept };
  const out = spoil(dec.decode(r.made.bytes));
  const same = run(sameButFeed(nc, read(out, dialect) as never, r.made, b, plan, a));
  return { text: out, said: 'text' in same ? same.what : `같음 ${same.moves}`, kept };
}
const NONE = '넣은 한도 안에서 바꿀 F가 없습니다.';

describe('토막마다 무는 양', () => {
  /** 이송 가운데 X가 x인 토막 */
  const at = (nc: Nc, b: Bites, x: number): number[] => {
    const p = nc.moves.points;
    let k = -1;
    for (let i = 0; i < b.count; i++) {
      const v = b.move[i]! * 3;
      if (p[v] !== p[v + 3] && Math.abs(p[v]! + ((p[v + 3]! - p[v]!) * (b.from[i]! + b.to[i]!)) / 2 - x) <= b.size) k = i;
    }
    return [b.area[k]!, b.angle[k]!, b.chip[k]!, b.depth[k]!, b.state[k]!, b.over[k]!];
  };

  it('온 폭 홈 · 옆 깎기 · 볼 · 램프의 단면과 각과 칩. 닿지 않는 데와 다 깎은 바닥을 되짚는 데는 다르다', () => {
    const rows: [string, number[], number, string?][] = [
      ['G0 X-10. Y20. Z5.\nZ-4.\nG1 X90. F300.\n', [40, 180, 1, 4, 2], 1],
      // 폭 3: 각 = acos(1 − 2 × 3 ÷ 10), 칩 = 그 sin
      ['G0 X-10. Y-2. Z5.\nZ-4.\nG1 X90. F300.\n', [12, 66.4, 0.917, 4, 2], 2.2],
      ['G0 X-10. Y20. Z5.\nZ-5.\nG1 X90. F300.\n', [(Math.PI * 25) / 2, 180, 1, 5, 2], 1.5, 'ball'],
      // 1 : 8로 내려감: 옆 단면 × cos + 바닥 × sin
      ['G0 X0. Y20. Z0.\nG1 X80. Z-10. F300.\n', [50 * Math.cos(Math.atan(1 / 8)) + 25 * Math.PI * Math.sin(Math.atan(1 / 8)), 180, 1, 5.1, 2], 3],
      ['G0 X-10. Y-7. Z5.\nZ-4.\nG1 X90. F300.\n', [0, 0, 0, 0, 0], 0],
      ['G0 X-10. Y20. Z5.\nZ-4.\nG1 X90. F300.\nX-10.\n', [0, 0, 0, 0, 1], 0],
    ];
    const far = rows.flatMap(([body, want, tol, kind]) => {
      const nc = read(H + body + E, 'fanuc');
      const got = at(nc, run(measureBites(input(nc, flat(10, kind)))), 40);
      const off = [tol, 9, 0.06, 0.15, 0];
      return want.some((v, k) => Math.abs(got[k]! - v) > off[k]!) || got[5]! < got[0]! ? [[body, want, got]] : [];
    });
    expect(far).toEqual([]);
  });

  it('볼은 앞쪽 끝이 소재를 벗어나도 바닥 쪽이 다 나갈 때까지 깎는 것으로 센다(633차)', () => {
    // 반지름 5, 깊이 4: 중심이 X75를 지나 앞쪽 끝이 소재(X80)를 벗어나도, 높이가 낮은 면일수록 덜 앞서 있어 아직 살 안이다
    const nc = read(`${H}G0 X-10. Y20. Z5.\nZ-4.\nG1 X95. F300.\n${E}`, 'fanuc');
    const b = run(measureBites(input(nc, flat(10, 'ball'))));
    /** 중심이 80 − d일 때: 띠 s마다 살이 남은 높이(5 − √(25 − s² − d²)) − 바닥(5 − √(25 − s²)) */
    const left = (d: number): number => Array.from({ length: 2000 }, (_, k) => -5 + (k + 0.5) / 200).reduce((n, s) => n + Math.max(0, Math.sqrt(Math.max(0, 25 - s * s)) - Math.max(1, Math.sqrt(Math.max(0, 25 - s * s - d * d)))) / 200, 0);
    // 토막 안에서 가장 큰 것은 들어서는 자리의 것이다
    const p = nc.moves.points;
    const rows = Array.from({ length: b.count }, (_, k) => k).flatMap((k) => {
      const x = p[b.move[k]! * 3]! + (p[b.move[k]! * 3 + 3]! - p[b.move[k]! * 3]!) * b.from[k]!;
      return x >= 60 && x <= 90 ? [[x, b.area[k]!, b.over[k]!, left(Math.min(5, Math.max(0, 80 - x)))] as const] : [];
    });
    const far = rows.filter(([, area, over, want]) => Math.abs(area - want) > 4.5 || over < want - 0.6);
    expect([rows.filter(([x, area]) => x > 75.5 && area > 5).length > 0, rows.length > 10]).toEqual([true, true]);
    expect(far).toEqual([]);
  });

  it('워커의 실행기가 같은 값을 준다', () => {
    const nc = read(`${H}G0 X-10. Y20. Z5.\nZ-4.\nG1 X90. F300.\n${E}`, 'fanuc');
    const steps: (() => void)[] = [];
    let got: Bites | undefined;
    new SimRunner((m) => void (m.type === 'bite' && (got = m.result ?? got)), (f) => void steps.push(f), 1e9).handle({ type: 'bite', gen: 1, ...input(nc) } as never);
    while (steps.length) steps.shift()!();
    expect(got).toEqual(run(measureBites(input(nc))));
  });
});

describe('F만 고쳐 쓰기', () => {
  // 폭 3으로 옆을 깎다가 X50에서 꺾어 온 폭으로 들어간다
  const CORNER = 'G0 X-10. Y-2. Z5.\nZ-4.\nN40 G1 X50. F600. (WALL)\nY50.\n';

  it('귀에 닿기 앞부터 나눠 줄이고 넣은 가장 작은 F에서 멈춘다. 줄 번호와 주석, 띄어쓰기 없는 글은 그대로', () => {
    const r = fed(H + CORNER + E);
    expect(r.said).toBe('같음 4');
    const lines = r.text.split('\n');
    const last = lines.findIndex((l) => l.startsWith('N40'));
    const down = lines.slice(7, last + 1).map((l) => Number(/F(\d+)\./.exec(l)![1]));
    expect(lines[last]).toMatch(/^N40 G1 X50\. F\d+\. \(WALL\)$/);
    expect(down[0]).toBe(600);
    // 한 번에 25%까지: 600 480 384 …
    expect(down.slice(1).map((v, k) => down[k]! / v).filter((v) => v < 1.0 || v > 1.26)).toEqual([]);
// 온 폭으로 들어간 동안은 그 F 그대로이고, 소재(Y40)를 나온 뒤에 늘린다
    expect(lines.slice(last + 1, last + 3)).toEqual(['G1 Y38.', 'G1 Y40. F250.']);
    expect(fed((H + CORNER.replace('N40 ', '').replace(' (WALL)', '') + E).replace(/ /g, '')).text).toMatch(/\nG1X4\d\.?\d*F\d+\.\n(?:.*\n)*G1X50\.F\d+\.\n/);
    // 넘겨도 된다고 하지 않았고 줄일 한도도 없으면 바꿀 것이 없다
    expect(fed(H + CORNER + E, { limits: limit(null, 1200, 3000) }).said).toBe(NONE);
  });

  it('허공은 넣은 F로 가고, 살에 닿기 앞에 처음 F까지 내려온다. 소재를 어림했거나 다 깎은 바닥이면 올리지 않는다', () => {
    const air = 'G0 X-60. Y20. Z5.\nZ-4.\nG1 X90. F600.\n';
    const fast: Partial<FeedAsk> = { over: true, limits: limit(200, 1200, 3000), step: 0.5 };
    const r = fed(H + air + E, fast);
    expect(r.said).toBe('같음 3');
    const at = [...r.text.matchAll(/^G1 X(-?[\d.]+) F([\d.]+)$/gm)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(at.map((x) => x[1])).toEqual([3000, 2025, 1350, 900, 600]);
    // 날의 앞(X + 5)이 살(X0)에 닿기 3 mm 앞에서 이미 처음 F다
    expect(at[3]![0]).toBeLessThanOrEqual(-8);
    expect(fed(H + air + E, { ...fast, guessed: true }).said).toBe(NONE);
    const again = fed(`${H}G0 X-6. Y20. Z5.\nZ-4.\nG1 X86. F600.\nX-6.\n${E}`, { ...fast, chip: false });
    expect([...again.text.matchAll(/X([\d.]+) F(\d+)/g)].filter((m) => Number(m[1]) < 80 && Number(m[2]) > 600)).toEqual([]);
  });

  it('얕게 깎는 데는 부피율과 칩이 기준을 넘지 않게 올린다. 칸보다 얇은 벽이 남았을 수 있는 데는 허공이 아니다', () => {
    // 폭 3이 기준(단면 12, 칩 0.917). 폭 0.5는 칸 하나씩 더 보아 폭 1.5(칩 0.714)로 친다
    const light = `G0 X-10. Y-2. Z5.\nZ-4.\nG1 X90. F600.\nG0 Z5.\nX-10. Y-2.\nZ-8.\nG1 X90.\nG0 Z5.\nX-10. Y44.5\nZ-4.\nG1 X90.\n`;
    const most = (ask: Partial<FeedAsk>): number => Math.max(...[...fed(H + light + E, { limits: limit(null, 1200), ...ask }).text.matchAll(/F(\d+)/g)].map((m) => Number(m[1])));
    expect([most({ over: true }), most({ over: true, chip: false }), fed(H + light + E, { limits: limit(null, 1200) }).said]).toEqual([750, 1200, NONE]);
    // 깊이 6의 두 홈 사이에 0.3을 남기고 그 위(깊이 3)를 가로지른다
    const across = (y: number): string => `G0 X-10. Y10. Z5.\nZ-6.\nG1 X90. F600.\nG0 Z5.\nX-10. Y${y}\nZ-6.\nG1 X90.\nG0 Z5.\nX40. Y10.\nZ-3.\nG1 Y17. F60.\n`;
    const over: Partial<FeedAsk> = { over: true, limits: limit(null, 1200, 3000), lead: 0 };
    expect([fed(H + across(20.3) + E, over).said, /Y17\. F75\./.test(fed(H + across(19.5) + E, over).text)]).toEqual([NONE, true]);
  });

  it('원호는 같은 원호 위에서 나눈다: 가운데는 새 시작점에서, 반지름은 그대로. 세 컨트롤러', () => {
    const arc = (way: string): string => fed(`${H}G0 X-10. Y-2. Z5.\nZ-4.\nG1 X40. F600.\n${way}\nG1 Y50.\n${E}`, { limits: limit(100) }).text;
    // 가운데 (40, 13), 반지름 15
    const ij = [...arc('G3 X55. Y13. I0. J15.').matchAll(/^G3 X([\d.]+) Y(-?[\d.]+) I(-?[\d.]+) J([\d.]+) F/gm)].map((m) => m.slice(1).map(Number));
    expect(ij.length).toBeGreaterThan(1);
    let from = [40, -2];
    const off = ij.flatMap(([x, y, i, j]) => {
      const c = [from[0]! + i!, from[1]! + j!];
      from = [x!, y!];
      return [c[0]! - 40, c[1]! - 13, Math.hypot(x! - 40, y! - 13) - 15];
    });
    expect([Math.max(...off.map(Math.abs)) < 0.0012, from]).toEqual([true, [55, 13]]);
    expect(arc('G3 X55. Y13. R15.').match(/^G3 X\S+ Y\S+ R15\. F\S+$/gm)!.length).toBeGreaterThan(1);
    const sie = fed('G71 G90 G17 G94\nT1 M6\nS3000 M3\nTRANS X10\nG0 X-20 Y-2 Z5\nZ-4\nG1 X30 F600\nG3 X45 Y13 CR=15\nG1 Y50\nTRANS\nG0 Z50\nM30\n', { limits: limit(100) }, 'siemens');
    expect([sie.said, sie.text.match(/^G3 X\S+ Y\S+ CR=15 F\S+$/gm)!.length > 1]).toEqual(['같음 5', true]);
    const hei = fed('0 BEGIN PGM A MM\n1 TOOL CALL 1 Z S3000\n2 L X-10 Y-2 Z+50 R0 FMAX M3\n3 L Z-4 FMAX\n4 L X+40 F600\n5 CC X+40 Y+13\n6 C X+55 Y+13 DR+\n7 L Y+50\n8 L Z+50 FMAX M30\n9 END PGM A MM\n', { limits: limit(100) }, 'heidenhain');
    const cr = fed('0 BEGIN PGM A MM\n1 TOOL CALL 1 Z S3000\n2 L X-10 Y-2 Z+50 R0 FMAX M3\n3 L Z-4 FMAX\n4 L X+40 F600\n5 CR X+55 Y+13 R+15 DR+\n6 L Y+50\n7 L Z+50 FMAX M30\n8 END PGM A MM\n', { limits: limit(100) }, 'heidenhain');
    expect([cr.said, cr.text.match(/^\d+ CR X\S+ Y\S+ R\+15 DR\+ F\S+$/gm)!.length > 1]).toEqual(['같음 5', true]);
    expect([hei.said, hei.text.match(/^\d+ C X\S+ Y\S+ DR\+ F\S+$/gm)!.length > 1, hei.text.trim().split('\n').every((l, k) => l.startsWith(`${k} `))]).toEqual(['같음 5', true, true]);
  });

  it('손대지 않는 줄은 처음 F를 받는다: F 없는 사이클과 부프로그램 앞에 되돌리는 줄. F가 있으면 넣지 않는다', () => {
    const fast: Partial<FeedAsk> = { over: true, limits: limit(200, 1200, 3000) };
    const air = 'G0 X-60. Y20. Z5.\nZ-4.\nG1 X-7. F600.\n';
    const hole = fed(`${H}${air}G0 Z5.\nG81 X50. Y20. Z-6. R2.\nX60.\nG80\n${E}`, fast);
    expect([hole.said.startsWith('같음'), /\nF600\.\nG81 X50\. Y20\. Z-6\. R2\.\nX60\.\n/.test(hole.text), hole.kept]).toEqual([true, true, ['cycle 2']]);
    expect(fed(`${H}${air}G0 Z5.\nG81 X50. Y20. Z-6. R2. F100.\nG80\n${E}`, fast).text).toContain('\nG0 Z5.\nG81 X50.');
    const sub = fed(`${H}${air}G0 Z5.\nM98 P2\nG0 Z50.\nM30\nO2\nG1 X20.\nM99\n%\n`, fast);
    expect([/\nF600\.\nM98 P2\n/.test(sub.text), sub.kept]).toEqual([true, ['sub 1']]);
  });

  it('G95 · 건너뛰는 줄 · 식으로 적은 F · 지름을 모르는 공구는 그대로, 증분과 M이 함께 있는 줄은 나누지 않는다', () => {
    const body = (g1: string): string => `${H}G0 X-10. Y-2. Z5.\nZ-4.\n${g1}\n${E}`;
    expect(fed(body('G95\nG1 X50. F0.2\nY50.\nG94'))).toMatchObject({ said: NONE, kept: ['rev 2'] });
    expect(fed(body('/G1 X50. F600.\nG1 Y3.')).text).not.toMatch(/\/.*F(?!600)/);
    expect(fed(`${H}#1=600.\nG0 X-10. Y-2. Z5.\nZ-4.\nG1 X50. F#1\nY50.\n${E}`).said).toBe(NONE);
    expect(fed(body('G1 X50. F600.\nY50.'), { skip: new Map([[1, '']]) }).said).toBe(NONE);
    expect(fed(body('G91 G1 X60. F600.\nY52.\nG90')).text).toMatch(/G91 G1 X60\. F2\d\d\.\nY52\.(?: F\d+\.)?\nG90/);
    expect(fed(body('G1 X50. F600. M8\nY50.')).text).toMatch(/\nZ-4\.\nG1 X50\. F200\. M8\n/);
  });

  it('반경 보정을 켠 줄과 끄며 떠나는 줄은 나누지 않는다: 나누면 첫 조각에서 벽을 파고든다(633차)', () => {
    const body = (on: string, off: string): string => `G0 X-20. Y-15. Z5.\nZ-4.\n${on} X-8. Y3. F600.\nX77.\nY50.\n${off} X100. Y60.\n`;
    const g = [body('G41 D1 G1', 'G40 G1'), body('G41 D1 G1', 'G40\nG1')].map((t) => fed(H + t + E, { over: true, limits: limit(200, 1200, 3000) }));
    const hei = fed(`0 BEGIN PGM A MM\n1 TOOL CALL 1 Z S3000\n2 L X-20 Y-15 R0 FMAX M3\n3 L Z-4 R0 FMAX\n4 L X-8 Y+3 RL F600\n5 L X+77\n6 L Y+50\n7 L X+100 Y+60 R0\n8 L Z+50 R0 FMAX M30\n9 END PGM A MM\n`, { over: true, limits: limit(200, 1200, 3000) }, 'heidenhain');
    expect([...g, hei].map((x) => [x.said, /X100\. Y60\. F\d+|X\+100 Y\+60 R0 F\d+/.test(x.text), x.text.match(/\n/g)?.length])).toEqual([['같음 6', true, 14], ['같음 6', true, 15], ['같음 5', true, 10]]);
  });

  it('지은 글이 달라지면 잡는다: F · 나눈 점 · 되돌리는 줄 · 끝점 · 새 줄', () => {
    // 끝에서 느린 채 마쳐 F 없는 구멍 앞에서 되돌린다
    const text = `${H}${CORNER.replace('Y50.', 'Y30.')}G0 Z5.\nG81 X70. Y20. Z-6. R2.\nG80\n${E}`;
    expect(fed(text).said).toMatch(/^같음/);
    const all: [string, (t: string) => string][] = [
      ['F', (t) => t.replace(/F390\./, 'F600.')],
      ['나눈 점', (t) => t.replace(/G1 X(\d+)\.? F390/, (_, x) => `G1 X${Number(x) + 1}. F390`)],
      ['되돌리는 줄', (t) => t.replace(/\nF600\.\nG81/, '\n(X)\nG81')],
      ['끝점', (t) => t.replace('X50.', 'X50.01')],
      ['공구', (t) => t.replace('S3000', 'S3500')],
      ['코드', (t) => t.replace('G80', 'M8 G80')],
    ];
    expect(all.filter(([, f]) => f(fed(text).text) === fed(text).text || fed(text, {}, 'fanuc', f).said.startsWith('같음')).map((x) => x[0])).toEqual([]);
  });
});
