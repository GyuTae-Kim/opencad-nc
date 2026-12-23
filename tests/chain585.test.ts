/**
 * 585차: 차례로 돌리는 프로그램들을 하나로 잇기(src/chain.ts)와 그것을 합친 프로그램과 견주기(src/compare.ts seamsOf).
 * 같은 뜻의 두 글로 본다: 공정마다 나눈 프로그램 여럿(저마다 머리·꼬리와 M30)과 그 가운데 줄만 이은 프로그램 하나.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { CHANGED, DIFF_WCS, ONLY, PLACE_ROW, comparePaths, runAll, unreadLines, type PathCompare } from '../src/compare';
import { chainNcFiles, parseNcFile, type NcProgram } from '../src/index';
import { FLAG_OFF_WORK, FLAG_TOOL_TILT } from '../src/model';

const bytes = (t: string): Uint8Array => new TextEncoder().encode(t);
const nc = (lines: readonly string[], ext = 'nc', turns = true) => parseForView(`a.${ext}`, bytes(lines.join('\n') + '\n'), { turns });
const chain = (parts: readonly (readonly string[])[], ext = 'nc') =>
  parseForView(`op.${ext}`, chainNcFiles(parts.map((l, k) => [{ name: `OP${k + 1}0.${ext}`, bytes: bytes(l.join('\n') + '\n') }])), { turns: true });
const places = (r: PathCompare): number[][] => Array.from({ length: r.count }, (_, k) => [0, 5, 6, 7].map((c) => r.places[k * PLACE_ROW + c]!));

let seed = 585;
const roll = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
const int = (a: number, b: number): number => a + Math.floor(roll() * (b - a + 1));
const of = <T>(l: readonly T[]): T => l[int(0, l.length - 1)]!;
/** 하나에서 셋까지, 같은 것은 한 번만(같은 가공을 제자리에서 되풀이하면 둘째의 절삭 줄은 움직이지 않아 빼도 다르지 않다) */
const some = <T>(l: readonly T[]): T[] => {
  const left = l.slice();
  return Array.from({ length: Math.min(l.length, int(1, 3)) }, () => left.splice(int(0, left.length - 1), 1)[0]!);
};

/** 공정 하나: 머리(모달을 모두 다시 적음), 가공, 물러나기. cuts = 가공 줄 가운데 빼거나 바꿀 수 있는 것(절삭 이동을 내는 줄) */
interface Op {
  tool: string;
  /** 자리·주축·길이 보정 */
  lead: string[];
  body: string[];
  cuts: number[];
}
interface Shop {
  ext: string;
  /** 합치면서 되풀이하지 않는 모달 */
  modal: string[];
  open(k: number): string[];
  close: string[];
  /** 공정마다의 물러나기: 나눈 것에만 있는 것(합칠 때 덜어도 되는 것) */
  away: string[][];
  op(k: number): Op;
  subs: string[];
  /** 부프로그램이 M30 뒤에 오는가 */
}

/** Fanuc 밀링: 직선·원호·증분·구멍 사이클(되풀이)·부프로그램·지름 보정·G52·변수·작업 좌표계·극좌표·G68·배율·G18 */
const fanuc: Shop = {
  ext: 'nc',
  modal: ['G21 G90 G17 G40 G49 G80'],
  open: (k) => ['%', `O${k + 10} (OP${k + 1}0)`],
  close: ['M30', '%'],
  away: [['M9', 'M5', 'G91 G28 Z0', 'G90'], ['M9', 'G91 G28 Z0.', 'G28 X0. Y0.', 'G90'], ['M9', 'M5', 'G0 X0. Y150.']],
  op(k) {
    const [x, y] = [int(0, 80), int(0, 80)];
    const wcs = of(['G54', 'G54', 'G55', 'G56']);
    const lead = [`${wcs} G0 X${x}. Y${y}.`, `S${int(8, 40)}00 M3`, `G43 H${k + 1} Z50. M8`];
    const kinds: (() => [string[], number[]])[] = [
      () => [['G0 Z2.', `G1 Z-${int(1, 9)}. F${int(1, 5)}00`, `X${x + int(5, 30)}. F${int(6, 9)}00`, `Y${y + int(5, 30)}.`, `G2 X${x + 40}. Y${y + 40}. R40.`, `G1 X${x}.`, 'G0 Z50.'], [2, 3, 5]],
      () => [['G0 Z2.', 'G91', `G1 Z-${int(3, 9)}. F200`, `X${int(2, 9)}.5`, `Y-${int(2, 9)}.25`, `G3 X6. Y0 I3. J0`, 'G90', 'G0 Z50.'], [3, 4]],
      () => [[`G99 G${of([81, 83, 73])} Z-${int(8, 20)}. R2. Q3. F150 K0`, `X${x + 5}. Y${y + 5}.`, `X${x + 25}.`, `G91 X8. K${int(2, 4)}`, 'G90 G80', 'G0 Z50.'], [1, 2, 3]],
      () => [['G0 Z3.', `M98 P9001 L${int(1, 3)}`, 'G90 G0 Z50.'], [1]],
      () => [['G0 Z2.', `G1 Z-${int(1, 9)}. F300`, `G41 D${k + 1} X${x + 10}. F600`, `Y${y + 30}.`, `X${x + 35}.`, `G40 Y${y}.`, 'G0 Z50.'], [3, 4]],
      () => [[`G52 X${int(1, 9)}. Y${int(1, 9)}.`, `X${x}. Y${y}.`, 'Z2.', `G1 Z-${int(1, 9)}. F300`, `X${x + int(5, 30)}.`, 'G0 Z50.', 'G52 X0 Y0'], [4]],
      () => [[`#101=${int(3, 9)}.`, 'G0 Z2.', 'G1 Z-#101 F300', `X[${x + 10}+#101]`, `Y[${y}+#101*2]`, 'G0 Z50.'], [3, 4]],
      () => [[`G68 X${x}. Y${y}. R${int(1, 8)}0.`, `X${x}. Y${y}.`, 'Z2.', `G1 Z-${int(1, 9)}. F300`, `X${x + int(5, 30)}.`, 'G0 Z50.', 'G69'], [4]],
      () => [['G16', `X${int(20, 40)}. Y${int(1, 8)}0.`, 'Z2.', `G1 Z-${int(1, 9)}. F300`, `Y${int(9, 17)}0.`, 'G0 Z50.', 'G15'], [4]],
      () => [['G0 Z2.', 'G18', `G1 Z-1. F300`, `G2 X${x + 20}. Z-1. R10.`, 'G17', 'G0 Z50.'], [3]],
    ];
    const got = some(kinds).map((f) => f());
    const body: string[] = [];
    const cuts: number[] = [];
    for (const [l, c] of got) {
      cuts.push(...c.map((i) => i + body.length));
      body.push(...l);
    }
    return { tool: `T${k + 1} M6`, lead, body, cuts };
  },
  subs: ['O9001', 'G91', 'G1 Z-4. F200', 'X12.', 'Y7.', 'G0 Z4.', 'G90', 'M99'],
};

/** Sinumerik: 프레임(TRANS · ROT) · CR= · 증분 IC · R 변수 · MCALL */
const siemens: Shop = {
  ext: 'mpf',
  modal: ['G71 G90 G17 G40 G60'],
  open: (k) => [`; OP${k + 1}0`],
  close: ['M30'],
  away: [['M9', 'M5', 'SUPA G0 Z0 D0'], ['M9', 'G0 X0 Y150']],
  op(k) {
    const [x, y] = [int(0, 80), int(0, 80)];
    const lead = [`${of(['G54', 'G54', 'G55'])} G0 X${x} Y${y}`, `S${int(8, 40)}00 M3`, 'D1 Z50 M8'];
    const kinds: (() => [string[], number[]])[] = [
      () => [['G0 Z2', `G1 Z-${int(1, 9)} F${int(1, 5)}00`, `X${x + int(5, 30)} F${int(6, 9)}00`, `Y=IC(${int(5, 30)})`, `G2 X${x + 40} Y${y + 40} CR=60`, 'G0 Z50'], [2, 3]],
      () => [[`TRANS X${int(1, 9)} Y${int(1, 9)}`, `X${x} Y${y}`, 'Z2', `G1 Z-${int(1, 9)} F300`, `X${x + int(5, 30)}`, 'G0 Z50', 'TRANS'], [4]],
      () => [[`ROT Z${int(1, 8)}0`, `X${x} Y${y}`, 'Z2', `G1 Z-${int(1, 9)} F300`, `X${x + int(5, 30)}`, 'G0 Z50', 'ROT'], [4]],
      () => [['F150', `MCALL CYCLE81(50,0,2,-${int(5, 15)})`, `X${x} Y${y + 5}`, `X${x + 20}`, 'MCALL', 'G0 Z50'], [2, 3]],
      () => [[`R1=${int(3, 9)}`, 'G0 Z2', 'G1 Z=-R1 F300', `X=${x}+R1`, 'G0 Z50'], [3]],
    ];
    const body: string[] = [];
    const cuts: number[] = [];
    for (const [l, c] of some(kinds).map((f) => f())) {
      cuts.push(...c.map((i) => i + body.length));
      body.push(...l);
    }
    return { tool: `T="MILL_${k + 1}" M6`, lead, body, cuts };
  },
  subs: [],
};

/** Heidenhain 대화식: CC·C·원점 이동·사이클 200 */
const tnc: Shop = {
  ext: 'h',
  modal: [],
  open: (k) => [`BEGIN PGM OP${k + 1}0 MM`],
  close: ['M30', 'END PGM OP MM'],
  away: [['L Z0 R0 FMAX M91 M9'], ['L X+0 Y+150 R0 FMAX M9']],
  op(k) {
    const [x, y] = [int(0, 80), int(0, 80)];
    const lead = [`L X+${x} Y+${y} R0 FMAX M3`, 'L Z+50 R0 FMAX M8'];
    const kinds: (() => [string[], number[]])[] = [
      () => [['L Z+2 R0 FMAX', `L Z-${int(1, 9)} F${int(1, 5)}00`, `L X+${x + int(5, 30)} F${int(6, 9)}00`, `L IY+${int(5, 30)}`, 'CC IX+10 IY+0', `CP IPA+${int(3, 30)}0 DR+`, 'L Z+50 FMAX'], [2, 3, 5]],
      () => [['CYCL DEF 7.0 DATUM SHIFT', `CYCL DEF 7.1 X+${int(1, 9)}`, `L X+${x} Y+${y} FMAX`, 'L Z+2 FMAX', `L Z-${int(1, 9)} F300`, `L X+${x + int(5, 30)}`, 'L Z+50 FMAX', 'CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 X+0'], [5]],
    ];
    const body: string[] = [];
    const cuts: number[] = [];
    for (const [l, c] of some(kinds).map((f) => f())) {
      cuts.push(...c.map((i) => i + body.length));
      body.push(...l);
    }
    return { tool: `TOOL CALL ${of([`${k + 1}`, `"MILL_${k + 1}"`])} Z S${int(1, 9)}000`, lead, body, cuts };
  },
  subs: [],
};

/** 선반: 지름 X, 증분 U·W, G71 황삭 */
const lathe: Shop = {
  ext: 'nc',
  modal: ['G21 G18 G40 G99'],
  open: (k) => ['%', `O${k + 10} (LATHE OP${k + 1}0)`],
  close: ['M30', '%'],
  away: [['G0 X200. Z100.'], ['G28 U0 W0']],
  op(k) {
    const x = int(40, 60);
    const lead = ['G50 S3000', `G96 S${int(1, 3)}00 M3`, `G0 X${x + 4}. Z2.`];
    const kinds: (() => [string[], number[]])[] = [
      () => [[`G0 X${x - int(2, 9)}.`, `G1 Z-${int(9, 40)}. F0.2`, `X${x}.`, `U${int(1, 3)}. W-${int(1, 3)}.`, `G0 X${x + 4}. Z2.`], [1, 2, 3]],
      () => [[`G90 X${x - int(1, 5)}. Z-${int(9, 30)}. F0.2`, `X${x - int(6, 9)}.`, `G0 X${x + 4}. Z2.`], [1]],
    ];
    const body: string[] = [];
    const cuts: number[] = [];
    for (const [l, c] of some(kinds).map((f) => f())) {
      cuts.push(...c.map((i) => i + body.length));
      body.push(...l);
    }
    return { tool: `T0${k + 1}0${k + 1}`, lead, body, cuts };
  },
  subs: [],
};

/**
 * 이동마다의 모든 값(줄 번호만 빼고). 급속에 적힌 이송은 앞에서 남은 모달이라 프로그램마다 새로 시작하는 쪽에는 없다. 선반의 원점 쪽 급속의 회전수(G96)는 높이를 정하기 전의 지름으로 셈한다
 */
const whole = (p: NcProgram) => {
  const { line: _l, ...moves } = p.moves;
  const near = (v: number | undefined): number | undefined => (v === undefined ? v : Number(v.toPrecision(9)));
  const rapid = (v: number, i: number): number => (moves.kind[i] ? v : 0);
  return {
    moves: { ...moves, points: Array.from(moves.points, (v) => Math.round(v * 1e7) + 0), time: null, feed: Array.from(moves.feed, rapid), spindle: p.lathe ? Array.from(moves.spindle, rapid) : moves.spindle },
    arcs: { ...p.arcs, center: Array.from(p.arcs.center, (v) => Math.round(v * 1e7) + 0), sweep: Array.from(p.arcs.sweep, near) },
    holes: [p.holes.count, Array.from(p.holes.top, near), Array.from(p.holes.bottom, near), p.holes.tool, p.holes.cycle, p.holes.move],
    tools: p.tools.map((t) => [t.number, t.name, t.diameter, t.moveCount, t.cutMin?.map(near), t.cutMax?.map(near)]),
    box: [p.bounds?.min.map(near), p.bounds?.max.map(near), p.feedBounds?.min.map(near), p.feedBounds?.max.map(near)],
    runs: p.compRuns?.map(({ line: _x, source: _s, ...r }) => r),
    lengths: p.hLengths,
    turns: p.turns,
  };
};

/** 길이와 시간: 추정 높이를 정한 뒤 고쳐 더한 횟수가 달라 끝자리(이동의 시간은 32비트)가 다를 수 있어 백만분의 일까지 본다 */
const sums = (p: NcProgram): number[] => [
  ...p.moves.time,
  ...Object.entries(p.stats).filter(([k]) => k !== 'blocks').map(([, v]) => v as number),
  ...p.tools.flatMap((t) => [t.feedLength, t.rapidLength, t.time]),
];

const shops = { fanuc, siemens, tnc, lathe };

describe('나눈 프로그램을 이은 것 = 합친 프로그램', () => {
  it.each(Object.keys(shops) as (keyof typeof shops)[])('%s: 되풀이된 머리와 꼬리를 그대로 두고 M30만 빼면 이동·호·구멍·공구·시간이 모두 같다', (name) => {
    const s = shops[name];
    let moves = 0;
    for (let run = 0; run < 12; run++) {
      const away = of(s.away);
      const ops = Array.from({ length: int(2, 4) }, (_, k) => s.op(k));
      const text = (o: Op): string[] => [...s.modal, o.tool, ...o.lead, ...o.body, ...away];
      const parts = ops.map((o, k) => [...s.open(k), ...text(o), ...(s.subs.length ? ['M30', ...s.subs, '%'] : s.close)]);
      const one = [...s.open(0), ...ops.flatMap(text), ...(s.subs.length ? ['M30', ...s.subs, '%'] : s.close)];
      const opt = { gcode: { turns: true, lathe: 'auto' as const }, heidenhain: { turns: true } };
      const a = parseNcFile(`a.${s.ext}`, chainNcFiles(parts.map((l, k) => [{ name: `OP${k}.${s.ext}`, bytes: bytes(l.join('\n')) }])), opt);
      const b = parseNcFile(`a.${s.ext}`, one.join('\n'), opt);
      if ('part' in a || 'part' in b) throw new Error('판재');
      expect([run, a.program.lathe, a.program.dialect]).toEqual([run, name === 'lathe' ? true : undefined, b.program.dialect]);
      expect(whole(a.program), one.join('\n')).toEqual(whole(b.program));
      const [x, y] = [sums(a.program), sums(b.program)];
      expect([y.length, x.length, x.filter((v, i) => Math.abs(v - y[i]!) > 1e-6 * Math.max(1, Math.abs(v)))]).toEqual([b.program.moves.count + Object.keys(b.program.stats).length - 1 + 3 * b.program.tools.length, y.length, []]);
      // 줄은 저마다의 글에 있는 그 줄
      for (let i = 0; i < a.program.moves.count; i++) {
        const at = (p: NcProgram): string => new TextDecoder().decode(p.source.bytes).split('\n')[p.moves.line[i]!]!;
        expect(at(a.program)).toBe(at(b.program));
      }
      expect(a.program.seams!.length).toBe(ops.length - 1);
      moves += a.program.moves.count;
    }
    expect(moves).toBeGreaterThan(200);
  });
});

describe('나눈 것과 합친 것을 견주기', () => {
  it.each(['fanuc', 'siemens', 'tnc'] as const)('%s: 합치며 덜어 낸 머리·꼬리는 차이가 아니고, 빠지거나 바뀐 가공만 나온다', (name) => {
    const s = shops[name];
    const seen = { same: 0, cut: 0, edit: 0, seams: 0, steps: 0 };
    for (let run = 0; run < 24; run++) {
      const away = of(s.away);
      const ops = Array.from({ length: int(2, 4) }, (_, k) => s.op(k));
      const end = s.subs.length ? ['M30', ...s.subs, '%'] : s.close;
      const parts = ops.map((o, k) => [...s.open(k), ...s.modal, o.tool, ...o.lead, ...o.body, ...away, ...end]);
      const merge = (list: Op[]): string[] => [...s.open(0), ...s.modal, ...list.flatMap((o) => [o.tool, ...o.lead, ...o.body]), ...away, ...end];
      const a = chain(parts, s.ext).nc!;
      const same = runAll(comparePaths(a, nc(merge(ops), s.ext).nc!));
      expect([run, ...places(same)], parts.flat().join('\n')).toEqual([run]);
      seen.same++;
      seen.seams += same.seams.length / 4;
      seen.steps += same.a.n;
      // 한 가공을 빼거나 바꾼 것(합친 쪽) — 앞뒤를 바꿔도 같다
      const k = int(0, ops.length - 1);
      const line = of(ops[k]!.cuts);
      const drop = roll() < 0.5;
      const body = ops[k]!.body.slice();
      if (drop) body.splice(line, 1);
      else body[line] = body[line]!.replace(/([XY]=?(?:IC\()?[-+[]?)(\d+)/, (_, w: string, v: string) => `${w}${+v + 1}`);
      if (!drop && body[line] === ops[k]!.body[line]) continue;
      const other = nc(merge(ops.map((o, i) => (i === k ? { ...o, body } : o))), s.ext).nc!;
      const r = runAll(comparePaths(a, other));
      const back = runAll(comparePaths(other, a));
      const told = `${parts.flat().join('\n')}\n${k + 1}번째 프로그램에서 바꾼 것 ${ops[k]!.body[line]} → ${drop ? '없음' : body[line]}`;
      expect([run, r.count > 0, r.removed, r.added], told).toEqual([run, true, back.added, back.removed]);
      // 다르다고 나온 절삭은 모두 그 공정의 것이다
      const from = [0, ...a.seams!];
      for (let i = 0; i < r.a.n; i++)
        if (r.stateA[i] && r.a.cut[i]) {
          const at = r.a.first[i]!;
          expect([run, from.filter((f) => f <= at).length - 1], told).toEqual([run, k]);
        }
      seen[drop ? 'cut' : 'edit']++;
    }
    expect([seen.same, seen.cut > 5, seen.edit > 5, seen.seams > 20, seen.steps > 400]).toEqual([24, true, true, true, true]);
  });

  /** 구멍 하나씩 뚫는 두 공정. mid = 이은 자리에 적을 줄 */
  const HEAD = ['%', 'O1', 'G21 G90 G17', 'T1 M6', 'S900 M3', 'G54 G0 X0 Y0', 'G43 H1 Z50.', 'Z2.', 'G1 Z-9. F100'];
  const TAIL = ['G0 Z2.', 'G1 Z-9. F100', 'X90.', 'G0 Z50.', 'G91 G28 Z0', 'M30', '%'];
  const parts = [[...HEAD, 'G0 Z50.', 'G91 G28 Z0', 'M30', '%'], ['%', 'O2', 'G21 G90 G17', 'T1 M6', 'S900 M3', 'G54 G0 X60. Y0', 'G43 H1 Z50.', ...TAIL]];
  const join = (...mid: string[]): PathCompare => runAll(comparePaths(chain(parts).nc!, nc([...HEAD, ...mid, ...TAIL]).nc!));

  it('이은 자리: 접근 높이까지 물러나 건너가면 세지 않고, 더 낮게 건너가면 차이다', () => {
    expect([join('G0 Z50.', 'X60.').count, join('G0 Z50.', 'X60.').seams.length]).toEqual([0, 4]);
    // 옆으로 비켰다가 가도 높이만 본다
    expect(join('G0 Z60.', 'Y90.', 'X60. Y0').count).toBe(0);
    // Z2로 건너감: 물러나기를 빠뜨렸다
    const low = join('G0 Z2.', 'X60.');
    expect([places(low).map((p) => p[0]), low.seams]).toEqual([[ONLY], []]);
    // 깎는 이송으로 건너가면 급속의 문제가 아니라 다른 가공이다
    expect(join('G1 Z2.', 'X60.').count).toBeGreaterThan(0);
    // 나눈 것과 똑같이 물러나면 다른 것이 없다
    expect([join('G0 Z50.', 'G91 G28 Z0', 'G90 G0 X60. Y0', 'G43 H1 Z50.').count, join('G0 Z50.', 'G91 G28 Z0', 'G90 G0 X60. Y0', 'G43 H1 Z50.').seams]).toEqual([0, []]);
  });

  it('머리를 덜며 바뀐 것은 차이다: 남은 G91, 지운 G55, 지운 F·S', () => {
    const [x, y] = [parts[0]!, parts[1]!.map((l) => l.replace('G54', 'G55'))];
    const a = chain([x, y]).nc!;
    const c = (...mid: string[]): PathCompare => runAll(comparePaths(a, nc([...HEAD, ...mid, ...TAIL]).nc!));
    expect(places(c('G0 Z50.', 'G55 X60. Y0'))).toEqual([]);
    // G54로 남으면 그림은 같아도 다른 자리다
    expect(places(c('G0 Z50.', 'X60. Y0')).map((p) => [p[0], p[3]])).toEqual([[CHANGED, DIFF_WCS]]);
    expect(c('G0 Z50.', 'G91 G28 Z0', 'G55 X60. Y0', 'G43 H1 Z50.').count).toBeGreaterThan(0);
    // 첫 공정의 끝에 남은 M30에서 멈추면 뒤 가공은 빠진 것이다
    const stop = c('G0 Z50.', 'M30', 'G55 X60. Y0');
    expect([stop.removed > 2, [...stop.stateB].filter((v, i) => v && stop.b.cut[i])]).toEqual([true, []]);
  });

  it('되풀이된 G28·G55의 알림은 견주지 못한 부분으로 세지 않고, 덜어 낸 부르기는 센다', () => {
    const op = (o: number, x: number, call = true): string[] => ['%', `O${o}`, 'G21 G90 G17', 'T1 M6', 'S900 M3', `G55 G0 X${x}. Y0`, 'G43 H1 Z50.', 'Z2.', 'G1 Z-9. F100', ...(call ? ['G65 P9777 A1.'] : []), 'G0 Z50.', 'G91 G28 Z0', 'M30', '%'];
    const a = chain([[...HEAD, 'G0 Z50.', 'G91 G28 Z0', 'M30', '%'], op(2, 60), op(3, 80)]).nc!;
    const one = (...calls: string[][]) => nc([...HEAD, 'G0 Z50.', 'G55 X60. Y0', 'Z2.', 'G1 Z-9. F100', ...calls[0]!, 'G0 Z50.', 'X80.', 'Z2.', 'G1 Z-9. F100', ...calls[1]!, 'G0 Z50.', 'G91 G28 Z0', 'M30', '%']).nc!;
    const lost = (b: ReturnType<typeof one>, chained: boolean): string[][] => {
      const text = (p: typeof a, l: number): string => new TextDecoder().decode(p.source.bytes).split('\n')[l]!;
      return runAll(unreadLines([a.warnItems, b.warnItems], (side, l) => text(side ? b : a, l), chained)).map((l, side) => l.map((n) => text(side ? b : a, n)));
    };
    const both = one(['G65 P9777 A1.'], ['G65 P9777 A1.']);
    expect([runAll(comparePaths(a, both)).count, lost(both, true)]).toEqual([0, [[], []]]);
    expect(lost(both, false)[0]!.length).toBeGreaterThan(1);
    expect(lost(one(['G65 P9777 A1.'], []), true)).toEqual([['G65 P9777 A1.'], []]);
  });

  it('단위가 다른 프로그램도 잇고(첫 프로그램의 단위로), 추정 안전 높이가 다르다고 급속을 모두 다르다고 하지 않는다', () => {
    const inch = ['%', 'O2', 'G20 G90 G17', 'T1 M6', 'S900 M3', 'G54 G0 X2. Y0', 'G43 H1 Z2.', 'Z0.1', 'G1 Z-.5 F4.', 'X3.', 'G0 Z2.', 'G91 G28 Z0', 'M30', '%'];
    const mm = inch.map((l) => l.replace('G20', 'G21').replace(/([XZF])(-?[\d.]+)/g, (_, w: string, v: string) => `${w}${+(+v * 25.4).toFixed(4)}`)).filter((l) => l !== 'G91 G28 Z0');
    const a = chain([parts[0]!, inch]).nc!;
    expect(a.units).toBe('mm');
    expect(places(runAll(comparePaths(a, chain([parts[0]!, mm]).nc!))).map((p) => p[0])).toEqual([ONLY]);
    // 한쪽에만 높은 구멍이 있어 G28의 높이가 달라져도 그 구멍만 다르다
    const high = ['G0 Z90.', 'X30. Y30.', 'G1 Z80. F100', 'G0 Z90.'];
    const base = [...HEAD, 'G0 Z50.', 'G91 G28 Z0', 'G90 X20. Y5.', 'Z50.', 'G1 Z-3.', 'G0 Z50.', 'G91 G28 Z0', 'G90'];
    const r = runAll(comparePaths(nc([...base, 'M30']).nc!, nc([...base, 'G0 X20. Y5.', ...high, 'M30']).nc!));
    expect([r.removed, r.count]).toEqual([0, 1]);
  });

  it('첫 프로그램의 원점 값과 변수는 뒤에 남고, 부르는 파일은 프로그램마다 제 것이다', () => {
    const one = ['%', 'O1', 'G21 G90', 'G10 L2 P1 X0 Y0 Z0', 'G10 L2 P2 X100. Y0 Z0', '#500=7.', ...HEAD.slice(3), 'M98 P1', 'M30', '%'];
    const two = ['%', 'O2', 'G21 G90', 'T1 M6', 'S900 M3', 'G55 G0 X0 Y0', 'G43 H1 Z50.', 'Z2.', 'G1 Z-#500 F100', 'M98 P1', 'M30', '%'];
    const file = (name: string, l: string[]) => ({ name, bytes: bytes(l.join('\n') + '\n') });
    const res = parseForView('x.nc', chainNcFiles([[file('OP10.nc', one), file('O0001.nc', ['O1', 'G91 G1 X5.', 'G90', 'M99'])], [file('OP20.nc', two), file('O0001.nc', ['O1', 'G91 G1 Y5.', 'G90', 'M99'])]]));
    expect([res.job!.files, res.job!.chain, res.job!.main]).toEqual([['OP10.nc', 'O0001.nc', 'OP20.nc', 'O0001.nc'], [0, 2], 'x.nc']);
    const m = res.nc!.moves;
    const end = (i: number): number[] => [0, 1, 2].map((k) => m.points[(i + 1) * 3 + k]!);
    expect([end(m.count - 2), end(m.count - 1)]).toEqual([[100, 0, -7], [100, 5, -7]]);
    // 시작 줄은 표지 줄이고, 그다음 줄이 그 파일의 첫 줄이다
    const lines = new TextDecoder().decode(res.nc!.source.bytes).split('\n');
    expect(res.job!.starts.map((s, k) => (k ? lines[s + 1] : lines[s]))).toEqual(['%', 'O1', '%', 'O1']);
    expect(lines[m.line[m.count - 1]!]).toBe('G91 G1 Y5.');
  });

  it('테이블이 돌아간 채 끝난 프로그램 다음의 이동은 회전축을 적지 않아도 돌아간 자리의 것이다', () => {
    const op = (turn: string[], tail: string[]): string[] => ['G21 G90 G17', 'T1 M6', 'S900 M3', 'G54 G0 X0 Y0', ...turn, 'G43 H1 Z50.', 'Z2.', 'G1 Z-3. F100', 'X20.', 'G0 Z50.', ...tail];
    const ops = [op(['B150.'], []), op([], []), op(['B0'], [])];
    const a = chain(ops.map((l, k) => ['%', `O${k + 1}`, ...l, 'M30', '%'])).nc!;
    const b = nc(['%', 'O1', ...ops.flat(), 'M30', '%']).nc!;
    const mark = (p: typeof a): number[] => Array.from(p.moves.flags, (f) => f & (FLAG_TOOL_TILT | FLAG_OFF_WORK));
    expect(mark(a)).toEqual(mark(b));
    const [from, to] = a.seams!;
    expect([...new Set(mark(a).slice(from, to))]).toEqual([FLAG_TOOL_TILT | FLAG_OFF_WORK]);
    expect(mark(a).slice(-3)).toEqual([0, 0, 0]);
  });

  it('잇지 못하는 것은 까닭을 말한다: 형식이 다름, 단위가 다른 Heidenhain', () => {
    const f = (name: string, t: string) => ({ name, bytes: bytes(t) });
    expect(() => chainNcFiles([[f('a.nc', 'G1 X1')], [f('b.h', 'BEGIN PGM B MM\nL X+1\nEND PGM B MM')]])).toThrow('형식이 다른 프로그램');
    const h = (u: string) => f('a.h', `BEGIN PGM A ${u}\nL X+1 FMAX\nEND PGM A ${u}\n`);
    expect(() => parseForView('a.h', chainNcFiles([[h('MM')], [h('INCH')]]))).toThrow('단위(MM·INCH)가 다른');
  });
});
