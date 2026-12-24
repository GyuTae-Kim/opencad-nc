/**
 * 596차: 한 파일에 이어 적은 두 물림을 나눠 견주기(src/app/split.ts)와 나눌 자리의 기록(model.ts NcBreaks).
 *
 * 같은 부품을 파일 하나에 이어 적은 것과 둘로 나눠 적은 것의 답이 줄마다 같아야 하고, 그 답은 손으로 셈한 부피다.
 * 부품은 60 × 40 × 20 판: 위에 X로 가로지른 홈(y 8~12, 깊이 3), 아래에 Y로 가로지른 홈(x 18~22, 깊이 4)과 y 34 너머의 단(깊이 2).
 * 아래쪽 프로그램은 홈을 0.1 더 깊게, 단을 0.1 덜 깊게 깎는다. X축을 축으로 뒤집은 물림이라 그 좌표는 (x, 40 − y, −z − 20)이다
 */
import { describe, expect, it } from 'vitest';
import { plainText } from '../src/app/filetext';
import { parseForView } from '../src/app/payload';
import type { NcOpenOptions, NcPayload } from '../src/app/protocol';
import { goalSetup, goalTurns, type GoalPlace, type ShapeDoc } from '../src/app/shape-setup';
import { hasCuts, lowerOf, splitFind, splitLine, splitMove, splitNc, splitRows } from '../src/app/split';
import { chainNcFiles } from '../src/index';
import { BREAK_PROGRAM, BREAK_STOP, BREAK_WCS } from '../src/model';
import { compareFlip } from '../src/sim/flip';
import { MAX_GRID_NODES } from '../src/sim/grid';
import type { SimBox } from '../src/sim/setup';
import { boxOf, lookStl, readStl } from '../src/sim/target';
import { sourceLine } from '../src/text';
import { binary, boxes } from './stl-parts';

const read = (t: string, name = 'a.nc', o: NcOpenOptions = {}): ShapeDoc => {
  const r = parseForView(name, new TextEncoder().encode(t), o);
  return { nc: r.nc!, mpr: null, scene: r.scene };
};
const PART = readStl(binary(boxes([[0, 0, -20, 60, 40, 0, 1], [0, 8, -3, 60, 12, 0, 0], [18, 0, -20, 22, 40, -16, 0], [0, 34, -20, 60, 40, -18, 0]])));
const STOCK = { min: [0, 0, -20], max: [60, 40, 0] } as unknown as SimBox;
const TABLE = { '1': { kind: 'flat', diameter: 10 }, '2': { kind: 'flat', diameter: 4 } } as never;

/** 견준 답: 자리마다 [더함(+) · 파먹음(−)과 쪽, 부피, 깊이], 그리고 자리 · 모르는 것 · 급속까지 모두 적은 글 */
function compare(up: ShapeDoc, down: ShapeDoc, given = true, shift = [0, 40, -20]): { says: (string | number)[][]; all: string } {
  const place: GoalPlace = { unit: 'mm', shift: [0, 0, 0], tol: 0.05, more: [{ doc: down, pose: { up: 1, turn: 0 }, shift: shift.map((v) => (down.nc!.units === 'inch' ? v / 25.4 : v)) }] };
  const { turn, more } = goalTurns(up, place);
  const g = goalSetup(up, { ...lookStl(PART, turn, MAX_GRID_NODES), more: more!.map((m) => boxOf(PART, m)) }, place, { tools: TABLE, stock: () => (given ? STOCK : null), wcs: (v) => `G${54 + v}`, phone: false, cells: 40 });
  if (!('input' in g.ready)) return { says: [[plainText(g.ready)]], all: '' };
  const run = compareFlip(g.ready.input, PART);
  let r = run.next();
  while (!r.done) r = run.next();
  const { places, rapid, ...rest } = r.value.result;
  const round = (_k: string, v: unknown): unknown => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 + 0 : v);
  const line = (d: ShapeDoc, i: number): string => (i < 0 ? '' : sourceLine(d.nc!.source, d.nc!.moves.line[i]!).trim());
  return {
    says: places.map((p) => [`${p.more ? '+' : '-'}${['위', '아래', '뚫을 곳'][p.side ?? 0]}`, Math.round(p.volume * 10) / 10, Math.round(p.depth * 100) / 100]),
    all: JSON.stringify([places, rest, rapid.map(([n, i], k) => [n, line(k ? down : up, i)]), g.ready.doubts.map((x) => plainText(x.text)), g.stock, g.more![0]!.stock, g.more![0]!.box], round),
  };
}
/** 홈 (4 × 34 + 4 × 6) × 0.1, 단은 홈(x 18~22)이 둘로 가른다: 6 × 38 × 0.1과 6 × 18 × 0.1 */
const HAND = [['+아래', 22.8, 0.1], ['-아래', 16, 0.1], ['+아래', 10.8, 0.1]].map(([k, v, z]) => [k, expect.closeTo(v as number, 0), z]);

const HEAD = 'G21 G90 G17 G54\n';
const cut = (t: number | null, z: number | string, x0: number, y0: number, x1: number, y1: number): string => `${t ? `T${t} M6\n` : ''}G0 X${x0} Y${y0}\nZ5\nG1 Z${z} F200\nG1 X${x1} Y${y1}\nG0 Z5\n`;
const TOP = cut(2, -3, -5, 10, 65, 10);
const SLOT = (t: number | null = null, z: number | string = -4.1): string => cut(t, z, 20, -5, 20, 45);
const STEP = cut(1, -1.9, -8, 1, 68, 1);
const inch = (t: string): string => t.replace(/([XYZ])(-?[\d.]+)/g, (_, a: string, v: string) => `${a}${(Number(v) / 25.4).toFixed(7)}`);
const nc = (body: string, no = 1): string => `%\nO${no}\n${body}M30\n%\n`;

/** 갈래: 한 파일의 글, 뒤쪽만 따로 적은 글, 나눌 줄(글이 이것인 줄)과 몇 번째 */
interface Case {
  one: string;
  lower: string;
  at?: string;
  nth?: number;
  name?: string;
  upper?: string;
  free?: boolean;
  shift?: number[];
}
const flat = (join: string, below = SLOT(2) + STEP, lower = HEAD + below): Case => ({ one: nc(HEAD + TOP + join + below), lower: nc(lower), upper: nc(HEAD + TOP) });
const L = (...p: string[]): string => p.map((x) => `L ${x}\n`).join('');
const BLK = (x = 0): string => `BLK FORM 0.1 Z X+${x} Y+0 Z-20\nBLK FORM 0.2 X+${60 + x} Y+40 Z+0\n`;
const hTop = `TOOL CALL 2 Z S2000\n${L('X-5 Y+10 Z+5 R0 FMAX', 'Z-3 F200', 'X+65', 'Z+50 R0 FMAX')}`;
const hLow = (x = 0): string => `TOOL CALL 2 Z S2000\n${L(`X+${20 + x} Y-5 Z+5 R0 FMAX`, 'Z-4.1 F200', 'Y+45', 'Z+50 R0 FMAX')}TOOL CALL 1 Z S2000\n${L(`X+${x - 8} Y+1 Z+5 R0 FMAX`.replace('+-', '-'), 'Z-1.9 F200', `X+${68 + x}`, 'Z+50 R0 FMAX')}`;
const heid = (body: string, more = ''): string => `BEGIN PGM A MM\n${body}M30\n${more}END PGM A MM\n`;
const file = (name: string, t: string): { name: string; bytes: Uint8Array } => ({ name, bytes: new TextEncoder().encode(t) });
/** 두 파일을 차례로 이은 글(자리는 둘째 파일의 첫 줄) */
const chained = (upper: string, lower: string): Case => ({
  one: new TextDecoder().decode(chainNcFiles([[file('a.h', upper)], [file('b.h', lower)]])),
  lower,
  upper,
  at: 'BEGIN PGM A MM',
  name: 'a.h',
  free: true,
});
const CASES: Record<string, Case> = {
  '좌표계가 같고 공구를 바꿈': flat('M0 (FLIP)\n'),
  '좌표계만 바뀜(멈춤 없음)': { ...flat('G55\n', undefined, `G21 G90 G17 G55\n${SLOT(2)}${STEP}`), at: 'G55' },
  '원점의 값을 아는 좌표계': {
    one: nc(`G10 L2 P1 X-300 Y-200 Z-100\nG10 L2 P2 X-250 Y-230 Z-90\n${HEAD}${TOP}M0 (FLIP)\nG55\n${SLOT(2)}${STEP}`),
    lower: nc(`G21 G90 G17 G55\n${SLOT(2)}${STEP}`),
    upper: nc(HEAD + TOP),
  },
  '공구를 이어 씀': { ...flat('M00\n', SLOT() + STEP, HEAD + SLOT(2) + STEP), at: 'M00' },
  '단위가 바뀜': flat('M0 (FLIP)\nG20\n', inch(SLOT(2) + STEP), `G20 G90 G17 G54\n${inch(SLOT(2) + STEP)}`),
  '증분으로 시작함': flat('M0 (FLIP)\n', 'G91 G0 X-45 Y-15\nG90\nG1 Z-4.1 F200\nG1 Y45\nG0 Z5\n' + STEP, HEAD + SLOT(2) + STEP),
  '앞쪽에서 정한 변수를 씀': { one: nc(`${HEAD}#101=-4.1\n${TOP}M0 (FLIP)\n${SLOT(null, '#101')}${STEP}`), lower: nc(HEAD + SLOT(2) + STEP), upper: nc(HEAD + TOP) },
  '좌표를 돌린 채 넘어감': { one: nc(`${HEAD}${TOP}G68 X0 Y0 R90\nM0 (FLIP)\nG0 X-5 Y-20\nZ5\nG1 Z-4.1 F200\nG1 X45 Y-20\nG0 Z5\nG69\n${STEP}`), lower: nc(HEAD + SLOT(2) + STEP), upper: nc(HEAD + TOP) },
  '길이 보정을 켠 채': { one: nc(`${HEAD}T2 M6\nG43 H2\n${TOP.replace('T2 M6\n', '')}M0 (FLIP)\n${SLOT()}${STEP.replace('M6\n', 'M6\nG43 H1\n')}`), lower: nc(`${HEAD}T2 M6\nG43 H2\n${SLOT()}${STEP.replace('M6\n', 'M6\nG43 H1\n')}`), upper: nc(`${HEAD}T2 M6\nG43 H2\n${TOP.replace('T2 M6\n', '')}`) },
  '두 쪽을 부프로그램으로 부름': { one: `%\nO1\n${HEAD}M98 P101\nM0 (FLIP)\nM98 P102\nM30\nO101\n${TOP}M99\nO102\n${SLOT(2)}${STEP}M99\n%\n`, lower: nc(HEAD + SLOT(2) + STEP), upper: nc(HEAD + TOP) },
  '멈춤이 부프로그램에 있고 두 번째가 뒤집는 자리': { one: `%\nO1\n${HEAD}T2 M6\nM98 P103\n${TOP.replace('T2 M6\n', '')}M98 P103\n${SLOT()}${STEP}M98 P103\nM30\nO103\nM0\nM99\n%\n`, lower: nc(HEAD + SLOT(2) + STEP), upper: nc(HEAD + TOP), at: 'M0' },
  '고리 안의 멈춤을 두 번 지남': { one: nc(`${HEAD}#1=0\nWHILE[#1LT2]DO1\n#1=#1+1\nIF[#1EQ2]GOTO9\n${TOP}GOTO10\nN9\n${SLOT()}N10\nM1\nEND1\n${STEP}`), lower: nc(HEAD + SLOT(2) + STEP), upper: nc(HEAD + TOP), at: 'M1' },
  '멈춤이 여럿': { ...flat('M0 (FLIP)\n', `${SLOT(2)}M0 (CLEAR CHIPS)\n${STEP}`, HEAD + SLOT(2) + STEP) },
  '#3006으로 멈춤': { ...flat('#3006=1(TURN THE PART OVER)\n'), at: '#3006=1(TURN THE PART OVER)' },
  '소재를 정하지 않음': { ...flat('M0 (FLIP)\n'), free: true },
  'M30 뒤의 둘째 프로그램': { one: `${nc(HEAD + TOP)}${nc(HEAD + SLOT(2) + STEP, 2)}`, lower: nc(HEAD + SLOT(2) + STEP), upper: nc(HEAD + TOP), at: 'O2' },
  '번호도 %도 없이 이어진 둘째 프로그램(다른 단위 · 좌표계)': { one: `${HEAD}${TOP}M30\nG20 G90 G17 G55\n${inch(SLOT(2) + STEP)}M30\n`, lower: `G20 G90 G17 G55\n${inch(SLOT(2) + STEP)}M30\n`, upper: `${HEAD}${TOP}M30\n`, at: 'G20 G90 G17 G55' },
  'LinuxCNC의 팔레트 멈춤': { one: `${HEAD}G64 P0.01\n#<deep> = -4.1\n${TOP}M60\n${SLOT(2, '#<deep>')}${STEP}M2\n`, lower: `${HEAD}G64 P0.01\n${SLOT(2)}${STEP}M2\n`, upper: `${HEAD}G64 P0.01\n${TOP}M2\n`, at: 'M60', name: 'a.ngc' },
  'Siemens': { one: `G71 G90 G17 G54\n${TOP}MSG("FLIP")\nM0\nG55\n${SLOT(2)}${STEP}M30\n`, lower: `G71 G90 G17 G55\n${SLOT(2)}${STEP}M30\n`, upper: `G71 G90 G17 G54\n${TOP}M30\n`, at: 'M0', name: 'a.mpf' },
  'Heidenhain STOP': { one: heid(BLK() + hTop + 'STOP M5\n' + hLow()), lower: heid(hLow()), upper: heid(BLK() + hTop), at: 'STOP M5', name: 'a.h', free: true },
  'Heidenhain 공작물을 두 번 적음': { one: heid(`${BLK()}${hTop}L Z+100 R0 FMAX M0\n${BLK(100)}${hLow(100)}`), lower: heid(BLK(100) + hLow(100)), upper: heid(BLK() + hTop), at: 'L Z+100 R0 FMAX M0', name: 'a.h', free: true, shift: [100, 40, -20] },
  'Heidenhain 두 파일을 차례로 이음(저마다 공작물을 적음)': { ...chained(heid(BLK() + hTop), heid(BLK(100) + hLow(100))), shift: [100, 40, -20] },
  'Heidenhain 프리셋과 LBL': { one: heid(`${BLK()}CALL LBL 1\nCYCL DEF 247 PRESET ~ Q339=+2 ;NUMBER\nCALL LBL 2\n`, `LBL 1\n${hTop}LBL 0\nLBL 2\n${hLow()}LBL 0\n`), lower: heid(hLow()), upper: heid(BLK() + hTop), at: 'CYCL DEF 247 PRESET ~ Q339=+2 ;NUMBER', name: 'a.h', free: true },
};

/** 글이 at인 줄의 nth번째 자리에서 나눈 두 문서 */
function divide(c: Case): [ShapeDoc, ShapeDoc] | string {
  const d = read(c.one, c.name);
  const text = c.one.split('\n');
  const at = c.at ?? 'M0 (FLIP)';
  const row = splitRows(d.nc!).find((r) => text[r.line] === at);
  if (!row) return `자리가 목록에 없음: ${JSON.stringify(splitRows(d.nc!))}`;
  if (row.move < 0) return [d, { ...d, nc: lowerOf(read(c.one, c.name, { from: row.line }).nc!, d.nc!) }];
  const [upper, lower] = splitNc(d.nc!, splitFind(d.nc!, row)!);
  return [{ ...d, nc: upper }, { ...d, nc: lower }];
}

describe('한 파일에 이어 적은 두 물림', () => {
  it('나눠 견준 답이 두 파일로 적은 것과 줄마다 같고, 손으로 셈한 부피다', () => {
    const bad: unknown[] = [];
    let seen = 0;
    const files = new Map<string, ReturnType<typeof compare>>();
    for (const [name, c] of Object.entries(CASES)) {
      const parts = divide(c);
      if (typeof parts === 'string') {
        bad.push([name, parts]);
        continue;
      }
      const got = compare(...parts, !c.free, c.shift);
      const key = JSON.stringify([c.upper, c.lower, c.free, c.shift]);
      const want = files.get(key) ?? compare(read(c.upper!, c.name), read(c.lower, c.name), !c.free, c.shift);
      files.set(key, want);
      seen++;
      if (got.all !== want.all || !got.all) bad.push([name, got.says, want.says, got.all, want.all]);
      if (!c.free || c.name) expect(got.says, name).toEqual(HAND);
    }
    expect(bad).toEqual([]);
    expect(seen).toBe(23);
  });

  it('잇는 급속은 어느 쪽도 깎지 않는다: 앞쪽이 끝난 자리에서 뒤쪽 처음까지의 곧은 길이 소재를 지나도', () => {
    // 앞쪽이 소재 안(홈의 바닥)에서 끝나고 뒤쪽은 X · Y부터 적었다
    const c = flat('M0 (FLIP)\n', SLOT(2) + STEP);
    const one = c.one.replace('G1 X65 Y10\nG0 Z5\n', 'G1 X65 Y10\n');
    const [upper, lower] = divide({ ...c, one }) as [ShapeDoc, ShapeDoc];
    const got = compare(upper, lower);
    expect([got.says, /"rapid"/.test(got.all), JSON.parse(got.all)[2]]).toEqual([HAND, false, [[0, ''], [0, '']]]);
    // 나누지 않으면 그 급속은 소재를 지난다
    expect(read(one).nc!.moves.count).toBe(upper.nc!.moves.count + lower.nc!.moves.count);
  });

  it('앞쪽이나 뒤쪽에 절삭이 없는 자리는 목록에 넣지 않고, 줄 번호로 고르면 비었음을 안다', () => {
    const d = read(nc(`${HEAD}M0 (LOAD)\n${TOP}G55\nM0 (FLIP)\nG0 Z50\n${SLOT(2)}M0 (UNLOAD)\nG0 Z100\n`)).nc!;
    // 사이에 절삭이 없는 자리 둘(G55 · M0)은 하나다 — 멈춤으로 보인다
    expect(splitRows(d).map((r) => [r.kind, r.line])).toEqual([[BREAK_STOP, 11]]);
    const cuts = (line: number): boolean[] => splitNc(d, splitLine(d, line)!).map(hasCuts);
    expect([cuts(3), cuts(11), cuts(19)]).toEqual([[false, true], [true, true], [true, false]]);
    expect(splitLine(d, 21)).toBe(null);
  });

  it('멈춤이 없어 줄 번호로 나눠도, 두 번 적은 공작물은 저마다의 것이다', () => {
    const d = read(heid(BLK() + hTop + BLK(100) + hLow(100)), 'a.h').nc!;
    const [upper, lower] = splitNc(d, splitLine(d, [...sourceLines(d)].indexOf('BLK FORM 0.1 Z X+100 Y+0 Z-20'))!);
    expect([splitRows(d), upper.stock, lower.stock]).toEqual([[], STOCK, { min: [100, 0, -20], max: [160, 40, 0] }]);
  });

  it('줄 번호: 이동이 없는 줄이면 다음 줄이고, 여러 번 지나는 줄이면 차례를 고른다', () => {
    const d = read(nc(`${HEAD}M98 P7 L3\n(NOTE)\n${STEP}`).replace('M30\n%', `M30\nO7\nG91\n${TOP.replace(/G1 X65 Y10/, 'G1 X5')}G90\nM99\n%`)).nc!;
    const at = (line: number, nth?: number): unknown => ((r) => r && [r.line, r.nth, r.of, d.moves.line[r.move]])(splitLine(d, line, nth));
    const feed = [...sourceLines(d)].indexOf('G1 X5');
    expect([at(4), at(feed), at(feed, 2), at(feed, 9)]).toEqual([[6, 0, 1, 6], [feed, 0, 3, feed], [feed, 2, 3, feed], [feed, 2, 3, feed]]);
    const second = splitLine(d, feed, 1)!;
    expect([splitMove(d, second.move)!.nth, splitFind(d, second)!.move, splitFind(d, { kind: -1, line: feed, nth: 3 })]).toEqual([1, second.move, null]);
  });
});
function* sourceLines(d: NcPayload): Generator<string> {
  for (let i = 0; i < d.source.lineCount; i++) yield sourceLine(d.source, i);
}

describe('나눌 만한 자리의 기록', () => {
  it('컨트롤러마다의 멈춤 · 좌표계 · 다음 프로그램, 부프로그램을 부른 줄, 공구와 좌표계', () => {
    const two = `T1 M6\n${cut(null, -1, 0, 0, 9, 0)}`;
    const rows = (text: string, name = 'a.nc'): unknown[] => {
      const { nc: p } = read(text, name);
      const m = p!.moves;
      return splitRows(p!).map((r) => [r.kind, text.split('\n')[r.line], r.nth, r.of, r.call < 0 ? '' : text.split('\n')[r.call], `${m.tool[r.last]} G${54 + m.wcs[r.last]!}`, r.first < 0 ? '' : `${m.tool[r.first]} G${54 + m.wcs[r.first]!}`]);
    };
    const T = 'T1 G54';
    expect(rows(nc(`${HEAD}${two}M01\n${cut(2, -1, 0, 0, 9, 0)}G55\n${cut(null, -1, 0, 0, 9, 0)}`) + nc(`${two}`, 2) + `O3\n${two}M99\n%\n`)).toEqual([
      [BREAK_STOP, 'M01', 0, 1, '', '1 G54', '2 G54'],
      [BREAK_WCS, 'G55', 0, 1, '', '2 G54', '2 G55'],
      // 돌아가는(M99) O3은 부프로그램이다
      [BREAK_PROGRAM, 'O2', 0, 1, '', '2 G55', ''],
    ]);
    expect([T, rows(`%\nO1\n${HEAD}${two}M98 P5\n${two}M98 P5\n${two}M30\nO5\nM0\nM99\n%\n`)]).toEqual([T, [0, 1].map((k) => [BREAK_STOP, 'M0', k, 2, 'M98 P5', '1 G54', '1 G54'])]);
    // LinuxCNC의 o-코드와 M60은 다른 컨트롤러에서는 다른 뜻이다
    expect([rows(`${HEAD}G64 P0.1\n${two}M60\n${two}M2\nO7 SUB\nO7 ENDSUB\nM2\n`, 'a.ngc').length, rows(nc(`${HEAD}${two}M60\n${two}`)).length]).toEqual([1, 0]);
    expect(rows(`G71 G90 G54\n${two}SUB9\n${two}M30\n%_N_SUB9_SPF\nM0\nM17\n`, 'a.mpf')).toEqual([[BREAK_STOP, 'M0', 0, 1, 'SUB9', '1 G54', '1 G54']]);
    const h = (x: string): string => heid(`TOOL CALL 1 Z S1000\n${L('X+0 Y+0 Z+5 R0 FMAX', 'Z-1 F100', 'X+9')}${x}${L('X+0 Y+0 Z+5 R0 FMAX', 'Z-1 F100', 'X+9')}`);
    expect([h('STOP M5\n'), h('L Z+9 FMAX M1\n'), h('CYCL DEF 247 PRESET ~ Q339=+2 ;NUMBER\n'), h('M6\n')].map((t) => rows(t, 'a.h').map((r) => (r as unknown[])[0]))).toEqual([[BREAK_STOP], [BREAK_STOP], [BREAK_WCS], []]);
    // 자리가 없는 프로그램에는 칸도 없다
    expect(read(nc(HEAD + two)).nc!.breaks).toBe(undefined);
  });

  it('차례로 이은 프로그램들은 이은 자리가 자리다. 공구 주석의 지름은 그 프로그램의 단위다', () => {
    const joined = chainNcFiles([[file('a.nc', nc(`(T1 D=10. - FLAT END MILL)\n${HEAD}${cut(1, -1, 0, 0, 9, 0)}`))], [file('b.nc', nc(`(T2 D=0.25 - FLAT END MILL)\nG20 G90 G17 G54\n${inch(cut(2, -1, 0, 0, 9, 0))}`, 2))]]);
    const r = parseForView('a.nc', joined);
    const row = splitRows(r.nc!)[0]!;
    expect([row.kind, r.nc!.seams, row.move, r.nc!.tools.map((t) => [t.number, t.diameter])]).toEqual([BREAK_PROGRAM, [row.move], row.move, [[1, 10], [2, 6.35]]]);
    const [upper, lower] = splitNc(r.nc!, row);
    // 뒤쪽은 그 프로그램에 적은 수로
    expect([upper.units, lower.units, lower.tools.find((t) => t.number === 2)!.diameter, Math.max(...lower.moves.points.filter((_, k) => k % 3 === 0))]).toEqual(['mm', 'inch', expect.closeTo(0.25, 9), expect.closeTo(9 / 25.4, 7)]);
  });

  it('다음 프로그램에 없는 공구의 지름은 같은 번호의 앞 프로그램 것이고, 앞 프로그램의 좌표계와 견준 알림은 하지 않는다', () => {
    const one = nc(`(T2 D=4. - FLAT END MILL)\n${HEAD}${TOP}`) + nc(`G20 G90 G17 G55\n${inch(SLOT(2))}`, 2);
    const d = read(one).nc!;
    const line = d.breaks!.next[0]!;
    const low = lowerOf(read(one, 'a.nc', { from: line }).nc!, d);
    expect([sourceLine(d.source, line), low.units, low.tools[0]!.diameter, low.warnItems]).toEqual(['O2', 'inch', expect.closeTo(4 / 25.4, 9), []]);
  });
});
