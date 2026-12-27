/**
 * 641차: 남은 살 깎기의 셈(src/rest.ts)과 글(src/rest-write.ts). 답은 모두 손셈이다: 직각의 귀에 남는 살은 R(√2 − 1).
 * 표에서 지은 무작위 포켓을 따로 짠 해석기로 견준 것은 README 641차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { checkRest, makeRest, type RestAsk, type RestMade } from '../src/rest';
import { chainRest, checkChain } from '../src/rest-join';
import { sameRest, writeRest, type RestTool } from '../src/rest-write';
import type { SimMoves } from '../src/sim/engine';
import { simToolRows, usedTools } from '../src/sim/setup';
import { compPlan, viaOf, widenMoves, type CompAs } from '../src/sim/via';
import { sourceLine } from '../src/text';

const run = <T>(g: Generator<unknown, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const read = (text: string, name: string) => parseForView(name, new TextEncoder().encode(text), name.endsWith('.h') ? {} : { dialect: name.endsWith('.mpf') ? 'siemens' : 'fanuc' }).nc!;
type Doc = ReturnType<typeof read>;
const movesOf = (nc: Doc): SimMoves => ({ count: nc.moves.count, kind: nc.moves.kind, points: nc.moves.points, tool: nc.moves.tool, flags: nc.moves.flags, arc: nc.moves.arc, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep });
interface Got {
  nc: Doc;
  ask: RestAsk;
  made: RestMade;
}
function rest(text: string, o: Partial<RestAsk> = {}, name = 'a.nc', as: CompAs | null = 'outline'): Got {
  const nc = read(text, name);
  const m = nc.moves;
  const rows = simToolRows({ tools: nc.tools, units: nc.units, used: usedTools(m.tool, m.count), lineAt: (i) => sourceLine(nc.source, i), lineCount: nc.source.lineCount }, {});
  const plan = nc.compRuns?.length ? compPlan(nc, { tool: (n) => ({ radius: rows.find((r) => r.number === n)!.tool.diameter / 2, kind: 'flat', sure: true }), machine: () => null, as }) : null;
  const via = plan && viaOf(nc, plan);
  const moves = movesOf(nc);
  const ask: RestAsk = { written: { ...moves, line: m.line }, path: via ? widenMoves(moves, via.via) : moves, of: via ? via.via.of : Int32Array.from({ length: m.count }, (_, i) => i), plan, tools: rows.map((r) => ({ number: r.number, tool: r.tool, sure: true })), top: 0, dia: 4, flute: 20, reach: 30, down: 5, side: 1, leave: 0, corner: null, walls: false, least: 0.05, mm: 1, ...o };
  return { nc, ask, made: run(makeRest(ask)) };
}
/** 자리마다 [x, y, z, 지금, 뒤, 까닭] */
const says = ({ made }: Got) => made.places.map((p) => [...p.at, p.before, p.after].map((v) => Number(v.toFixed(3)))).map((l, k) => [...l, made.places[k]!.why]).sort((a, b) => (a[2] as number) - (b[2] as number) || (a[0] as number) - (b[0] as number) || (a[1] as number) - (b[1] as number));
const K = Math.SQRT2 - 1;
const fix = (v: number): number => Number(v.toFixed(3));
const four = (x0: number, y0: number, x1: number, y1: number, z: number, before: number, after: number, why: string | null = null) => [[x0, y0], [x0, y1], [x1, y0], [x1, y1]].map(([x, y]) => [x, y, z, fix(before), fix(after), why]);
const HEAD = 'G21 G90 G17 G54 G40\nG91 G28 Z0.\nG90\nT1 M6 (T1 D10 END MILL 4 FLUTE)\nS1000 M3\nG43 H1 Z50. M8\n';
const path = (l: number[][]): string => l.map(([x, y]) => `X${x}. Y${y}.\n`).join('');
/** 네모난 포켓: 가운데 길로 비우고 윤곽을 왼쪽 보정으로 */
function ring(x0: number, y0: number, x1: number, y1: number, z: number): string {
  const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const clear: number[][] = [];
  for (let d = 6; y0 + d < y1 - d; d += 7) clear.unshift([x0 + d, y0 + d], [x1 - d, y0 + d], [x1 - d, y1 - d], [x0 + d, y1 - d], [x0 + d, y0 + d]);
  return `G0 X${mx}. Y${my}. Z5.\nG1 Z${z}. F400\n${path([[x0 + 15, my], [x1 - 15, my], [mx, my], ...clear, [mx, my]])}G41 D1 G1 X${mx}. Y${y0}.\n${path([[x1, y0], [x1, y1], [x0, y1], [x0, y0], [mx, y0]])}G40 Y${my}.\nG0 Z5.\n`;
}
const POCKET = `${HEAD}${ring(0, 0, 60, 40, -5)}G0 Z50.\nM30\n`;
/** 보정 없이 공구의 가운데 길로만 돈 같은 포켓 */
const CENTER = `${HEAD}G0 X30. Y20. Z5.\nG1 Z-5. F400\n${path([[12, 12], [48, 12], [48, 28], [12, 28], [12, 12], [30, 5], [55, 5], [55, 35], [5, 35], [5, 5], [30, 5]])}G0 Z50.\nM30\n`;
const TOOL: RestTool = { call: '7', h: null, dia: 4, spin: 4000, feed: 500, plunge: 150, safe: 50, near: 2 };
/** 짓고 다시 읽는다. 글과, 다시 본 답(상태, 벽과 살) */
function write(g: Got, name = 'a.nc', tool: Partial<RestTool> = {}) {
  const t = { ...TOOL, ...tool };
  const move = g.nc.moves.line.indexOf(g.made.places.find((p) => p.cut >= 0)!.line);
  const w = run(writeRest(g.nc, move, g.made.cuts, t, name));
  if (!w.ok) return { why: w.whys[0]!, text: '', lines: [] as string[], checked: [] as unknown[], now: null };
  const now = read(w.made.text, name);
  return { why: null, text: w.made.text, lines: w.made.text.split('\r\n'), checked: [sameRest(g.nc, now, w.made, t, move), run(checkRest(g.ask, g.made, movesOf(now), t.near))], now };
}

describe('남은 자리와 두께', () => {
  it('직각의 귀 넷: 지금 R(√2 − 1), 깎은 뒤 r(√2 − 1). 여유와 도면의 귀 반지름을 지킨다', () => {
    expect(says(rest(POCKET))).toEqual(four(0, 0, 60, 40, -5, 5 * K, 2 * K));
    // 여유 0.2: 공구의 가운데가 (2.2, 2.2) → 2.2√2 − 2. 도면의 귀 R4: 4(√2 − 1)
    expect([rest(POCKET, { leave: 0.2 }), rest(POCKET, { corner: 4 })].map((g) => says(g)[0]![4])).toEqual([fix(2.2 * Math.SQRT2 - 2), fix(4 * K)]);
    // 큰 공구가 이미 낸 귀(R5)보다 굵게 남기라고 하면 깎을 것이 없다
    expect(rest(POCKET, { corner: 6 }).made.cuts).toEqual([]);
  });
  it('계단 포켓은 바닥마다 따로 보고, 날 길이는 깎는 높이에서, 홀더 밖 길이는 소재 윗면에서 잰다', () => {
    const step = `${HEAD}${ring(0, 0, 80, 60, -5)}${ring(20, 15, 60, 45, -10)}G0 Z50.\nM30\n`;
    expect(says(rest(step, { flute: 6 }))).toEqual([...four(20, 15, 60, 45, -10, 5 * K, 2 * K), ...four(0, 0, 80, 60, -5, 5 * K, 2 * K)]);
    expect([rest(step, { flute: 4 }), rest(step, { reach: 7 })].map((g) => says(g).map((x) => x[5]))).toEqual([Array(8).fill('flute'), [...Array(4).fill('reach'), ...Array(4).fill(null)]]);
    expect(rest(step, { down: 2 }).made.cuts.map((c) => [c.floor, c.levels]).sort()).toEqual([...Array(4).fill([-10, 3]), ...Array(4).fill([-5, 3])]);
  });
  it('뒤의 가공이 걷어 낸 벽과, 바닥 귀가 둥근 공구가 낸 벽, 일부러 남긴 여유는 깎지 않는다', () => {
    expect(says(rest(`${HEAD}${ring(20, 15, 60, 45, -5)}${ring(0, 0, 80, 60, -5)}G0 Z50.\nM30\n`))).toHaveLength(4);
    const round = rest(POCKET.replace('END MILL', 'BULL NOSE CR=1.'));
    expect([round.made.cuts, [...new Set(round.made.places.map((p) => p.why))]]).toEqual([[], ['round']]);
    // D가 공구보다 0.3 크다
    const rough = POCKET.replace('T1 M6', 'G10 L12 P1 R5.3\nT1 M6');
    expect([rest(rough), rest(rough, { leave: 0.3 })].map((g) => [[...new Set(g.made.places.map((p) => p.why))], g.made.cuts.length])).toEqual([[['stock'], 0], [[null], 4]]);
  });
  it('공구의 가운데 길만 적은 벽은 묻기 전에는 짓지 않고 귀의 수만 말한다', () => {
    const [mute, told] = [rest(CENTER), rest(CENTER, { walls: true })];
    expect([mute.made.unknown, mute.made.places, mute.made.cuts, says(told)]).toEqual([4, [], [], four(0, 0, 60, 40, -5, 5 * K, 2 * K)]);
    // 보정 값을 모르면 윤곽도 모른다
    expect(rest(POCKET, {}, 'a.nc', null).made.cuts).toEqual([]);
  });
  it('좁은 틈은 온 폭을 먹어도 된다고 할 때만 들어가고, 틈보다 굵은 공구는 앞까지만 깎는다고 한다', () => {
    // 윤곽은 40 × 30에 폭 8, 길이 20의 틈이 이어진 꼴인데 큰 공구는 포켓만 돌았다
    const only = rest(`${HEAD}${ring(0, 0, 40, 30, -5)}M30\n`).ask;
    const neck = (o: Partial<RestAsk>) => rest(`${HEAD}G0 X20. Y15. Z5.\nG1 Z-5. F400\nG41 D1 G1 X20. Y0.\n${path([[40, 0], [40, 11], [60, 11], [60, 19], [40, 19], [40, 30], [0, 30], [0, 0], [20, 0]])}G40 Y15.\nG0 Z50.\nM30\n`, { path: only.path, of: only.of, ...o }).made.places.find((p) => p.at[0] > 50)!;
    const [slim, wide, thick] = [neck({ dia: 6, side: 1 }), neck({ dia: 6, side: 6 }), neck({ dia: 9, side: 9 })];
    // 틈의 끝까지 20, 뚫고 나면 귀마다 3(√2 − 1). ø9는 (9 − 8) 때문에 들어가지 못한다
    expect([[slim.why, slim.cut], [wide.why, fix(wide.before), fix(wide.after)], [thick.why, thick.cut >= 0, thick.after > 15]]).toEqual([['slot', -1], [null, 20, fix(3 * K)], ['part', true, true]]);
  });
  it('짧은 직선으로 이은 둥근 귀의 마디는 남은 살로 세지 않는다', () => {
    const bow = (cx: number, cy: number, a0: number): string => Array.from({ length: 9 }, (_, k) => `X${(cx + 6 * Math.cos(a0 + (k * Math.PI) / 16)).toFixed(4)} Y${(cy + 6 * Math.sin(a0 + (k * Math.PI) / 16)).toFixed(4)}\n`).join('');
    const text = POCKET.replace(/G41 D1 [^]*?G40/, `G41 D1 G1 X30. Y0.\n${bow(54, 6, -Math.PI / 2)}${bow(54, 34, 0)}${bow(6, 34, Math.PI / 2)}${bow(6, 6, Math.PI)}X30. Y0.\nG40`);
    expect([rest(text).made.places, rest(text, { least: 0.01 }).made.places.length]).toEqual([[], 28]);
  });
});

describe('새 프로그램', () => {
  it('본 프로그램의 올리는 줄 · 원점 · 길이 보정 · 절삭유를 따르고, 다시 읽어 길과 벽이 맞다', () => {
    const w = write(rest(POCKET, { down: 3 }));
    expect(w.checked).toEqual([null, null]);
    expect(w.lines.slice(0, 12)).toEqual(['%', '(REST MILLING AFTER A.NC)', '(RUN ONCE IN THE AIR FIRST)', 'G21 G90 G17 G40 G80 G49 G94', 'G91 G28 Z0.', 'G90', 'T7 M6 (T7 D4 END MILL)', 'G54', 'S4000 M3', expect.stringMatching(/^G0 X[\d.]+ Y[\d.]+$/), 'G43 H7 Z50.', 'M8']);
    expect(w.lines.slice(-8)).toEqual(['G0 Z50.', 'M9', 'M5', 'G91 G28 Z0.', 'G90', 'M30', '%', '']);
    // 층은 -2.5와 -5. 소재 윗면 밑으로는 급속이 없다
    expect([...new Set(w.lines.flatMap((l) => /^G.*Z(-[\d.]+)/.exec(l)?.[1] ?? []))]).toEqual(['-2.5', '-5.']);
    expect(w.lines.filter((l) => /^G0 .*Z-/.test(l))).toEqual([]);
  });
  it('하이덴하인과 Sinumerik의 글로도 짓는다', () => {
    const h = `BEGIN PGM A MM\nTOOL CALL 1 Z S1000 ; D10 END MILL 4 FLUTE\nL X+30 Y+20 Z+5 R0 FMAX M3\nL Z-5 F400\n${[[15, 20], [45, 20], [45, 13], [47, 13], [47, 27], [13, 27], [13, 13], [30, 13], [30, 6], [54, 6], [54, 34], [6, 34], [6, 6], [30, 6], [30, 20]].map(([x, y]) => `L X+${x} Y+${y}\n`).join('')}L X+30 Y+0 RL\nL X+60\nL Y+40\nL X+0\nL Y+0\nL X+30\nL Y+20 R0\nL Z+50 R0 FMAX M30\nEND PGM A MM\n`;
    const hei = write(rest(h, {}, 'a.h', null), 'a.h', { call: 'FINE' });
    expect([hei.checked, hei.lines[3], hei.lines[4], hei.lines.at(-2)!.replace(/^\d+ /, '')]).toEqual([[null, null], '3 TOOL CALL "FINE" Z S4000 ; D4 END MILL', '4 L Z+50 R0 FMAX M3', 'END PGM A_REST MM']);
    const s = POCKET.replace(/G21 [^]*?M8\n/, '; T1 D10 END MILL 4 FLUTE\nG71 G90 G17 G54 G40\nG0 SUPA Z0 D0\nT1\nM6\nS1000 M3\nG0 Z50 D1 M8\n').replace('G41 D1', 'G41');
    const sie = write(rest(s, {}, 'a.mpf'), 'a.mpf');
    expect([sie.checked, sie.lines.slice(2, 11)]).toEqual([[null, null], ['G71 G90 G17 G40 G94', 'G0 SUPA Z0 D0', 'T7 ; D4 END MILL', 'M6', 'G54', 'S4000 M3', expect.stringMatching(/^G0 X/), 'G0 Z50 D1', 'M8']]);
  });
  it('본 프로그램에 올리는 줄이 없으면 넣고 그렇다고 말한다', () => {
    const g = rest(POCKET.replace('G91 G28 Z0.\nG90\n', ''));
    const w = run(writeRest(g.nc, g.nc.moves.line.indexOf(g.made.places[0]!.line), g.made.cuts, TOOL, 'a.nc'));
    expect(w.ok && [w.made.notes.map((x) => x.text), sameRest(g.nc, read(w.made.text, 'a.nc'), w.made, TOOL, 20)]).toEqual([[expect.stringContaining('「G91 G28 Z0.」을(를) 넣었습니다.')], null]);
  });
  it('CAM이 머리에 적는 G91.1은 막지 않고, 뜻을 모르는 M 코드는 넣지 않았다고 말한다', () => {
    const g = rest(POCKET.replace('G21 G90', 'G91.1\nG21 G90').replace('M8', 'M88'));
    const w = run(writeRest(g.nc, g.nc.moves.line.indexOf(g.made.places[0]!.line), g.made.cuts, TOOL, 'a.nc'));
    expect(w.ok && w.made.notes.map((x) => [x.text.slice(0, 29), x.line])).toEqual([['앱이 뜻을 모르는 M 코드는 넣지 않았습니다(M88)', 6]]);
  });
  it('원점이 둘이거나, 원점을 바꾸는 줄이 있거나, H가 공구 번호와 다르면 짓지 않고 까닭을 말한다. 반지름을 적는 G10은 괜찮다', () => {
    const why = (text: string, tool: Partial<RestTool> = {}) => write(rest(text), 'a.nc', tool).why?.text.slice(0, 9) ?? null;
    expect([why(POCKET.replace('M30', `G55\n${ring(0, 0, 60, 40, -5)}M30`)), why(POCKET.replace('T1 M6', 'G10 L2 P1 X0. Y0. Z0.\nT1 M6')), why(POCKET.replace('H1', 'H21')), why(POCKET.replace('H1', 'H21'), { h: 27 }), why(POCKET.replace('T1 M6', 'G10 L12 P1 R5.\nT1 M6'))]).toEqual(['작업 좌표계를 둘', '원점이나 보정 값', '본 프로그램이 공', null, null]);
  });
  it('642차: 본 프로그램에 이은 한 파일은 두 프로그램의 줄과 이동이 그대로이고 끝나는 줄이 하나다. 좌표계가 달라지면 잇지 않는다', () => {
    const chain = (text: string, name = 'a.nc', o: object = { dialect: 'fanuc' }) => {
      const g = rest(text, {}, name);
      const w = write(g, name);
      const enc = new TextEncoder();
      const got = run(chainRest({ doc: g.nc, bytes: enc.encode(text), box: null }, { doc: w.now!, bytes: enc.encode(w.text), box: null }, '7'));
      if (!got.ok) return got.whys[0]!.text.slice(0, 13);
      const now = parseForView(name, got.made.bytes.slice(), { ...o, again: true }).nc!;
      const out = new TextDecoder().decode(got.made.bytes).split(/\r?\n/);
      return [run(checkChain(g.nc, now, got.made)), out.filter((l) => l === 'M30').length, out.indexOf('T1 M6 (T1 D10 END MILL 4 FLUTE)') < out.indexOf('T7 M6 (T7 D4 END MILL)')];
    };
    expect([chain(POCKET), chain(POCKET.replace('G54 G40', 'G40\nG55\nG0 X0. Y0.\nG54'))]).toEqual([[null, 1, true], '본 프로그램이 여러 작업']);
  });
  it('642차: 본 프로그램의 다른 공구가 쓰는 H에는 새 공구의 길이를 넣게 하지 않는다. 같은 공구면 그 H를 쓴다', () => {
    const own = POCKET.replace('M30', 'G91 G28 Z0.\nG90\nT7 M6\nG54 G0 X30. Y20. S900 M3\nG43 H27 Z15.\nG1 Z5. F90.\nG0 Z15.\nM30');
    const got = (text: string, h: number | null) => ((w) => w.why?.text.slice(0, 17) ?? w.lines.find((l) => l.startsWith('G43')))(write(rest(text), 'a.nc', { h }));
    expect([got(POCKET, 1), got(POCKET, 5), got(own, 7), got(own, null)]).toEqual(['H1은(는) 본 프로그램의 T1', 'G43 H5 Z50.', '본 프로그램은 T7에 H27을(', 'G43 H27 Z50.']);
  });
  it('다시 볼 때 잘못된 길을 놓치지 않는다: 살로 내려감 · 급속 · 벽 · 바닥 · 덜 깎음', () => {
    const g = rest(POCKET);
    const good = write(g);
    const see = (from: RegExp, to: string, all = false): string | undefined => {
      const text = all ? good.text.replaceAll(new RegExp(from.source, 'g'), to) : good.text.replace(from, to);
      expect(text).not.toBe(good.text);
      return run(checkRest(g.ask, g.made, movesOf(read(text, 'a.nc')), 2))?.fault;
    };
    const plunge = good.lines.find((l) => l.startsWith('G1 Z-5.'))!;
    expect([see(new RegExp(plunge.replace(/\./g, '\\.')), `G1 X58.5 Y1.5 F500.\n${plunge}`), see(/G0 Z2\./, 'G0 Z-4.'), see(/Y2\. F500\./, 'Y1.9 F500.', true), see(/G1 Z-5\./, 'G1 Z-5.1'), see(/\(CORNER 4[^]*?G0 Z50\./, 'G0 Z50.')]).toEqual(['plunge', 'rapid', 'wall', 'deep', 'left']);
  });
});
