/**
 * 601차: 더한 파일에 물림이 여럿 들어 있을 때 그 파일 안에서 나누기(src/app/setups.ts sourceOf · carve).
 *
 * 자는 같은 물림을 저마다 다른 파일로 더한 답이다: 부피 · 자리 · 적힌 줄이 모두 같아야 한다. 부품과 손셈은 597차와 같은 60 × 40 × 20 판이다(tests/setups597.test.ts).
 * 옆을 깎는 파일은 앞면(y 0, 깊이 6)과 뒷면(y 40, 깊이 3)에 X로 가로지른 홈을 낸다
 */
import { describe, expect, it } from 'vitest';
import { plainText } from '../src/app/filetext';
import { parseForView } from '../src/app/payload';
import { alternate, canSwap, carve, inOrder, joinedTo, newSetup, placeOf, placed, settleIn, sourceOf, type Setup } from '../src/app/setups';
import { goalSetup, goalTurns, type GoalPlace, type ShapeDoc } from '../src/app/shape-setup';
import { lowerOf, splitRows, type SplitRow } from '../src/app/split';
import { compareFlip } from '../src/sim/flip';
import { MAX_GRID_NODES } from '../src/sim/grid';
import { compareShapes } from '../src/sim/shape';
import { compareSides } from '../src/sim/sides';
import { boxOf, lookStl, readStl } from '../src/sim/target';
import { sourceLine } from '../src/text';
import { binary, boxes } from './stl-parts';

const read = (t: string, from?: number): ShapeDoc => {
  const r = parseForView('a.nc', new TextEncoder().encode(t), from ? { from } : {});
  return { nc: r.nc!, mpr: null, scene: r.scene };
};
const BASE = [[0, 0, -20, 60, 40, 0, 1], [0, 8, -3, 60, 12, 0, 0], [18, 0, -20, 22, 40, -16, 0], [0, 34, -20, 60, 40, -18, 0]];
const PART = readStl(binary(boxes(BASE)));
const SIDED = readStl(binary(boxes([[0, 0, -20, 60, 40, 0, 1], [0, 18, -3, 60, 22, 0, 0], [0, 0, -12, 60, 6, -8, 0], [0, 37, -12, 60, 40, -8, 0]])));
const STOCK = { min: [0, 0, -20], max: [60, 40, 0] };
const LEAD = { pose: { up: 0, turn: 0 }, shift: [0, 0, 0] };
type Turns = (Setup | null)[];

const TOOLS = '(T1 D=10. CR=0. - FLAT END MILL)\n(T2 D=4. CR=0. - FLAT END MILL)\n';
const HEAD = 'G21 G90 G17 G54\n';
const cut = (t: number, z: number, x0: number, y0: number, x1: number, y1: number): string => `T${t} M6\nG0 X${x0} Y${y0}\nZ5\nG1 Z${z} F200\nG1 X${x1} Y${y1}\nG0 Z5\n`;
const ROUGH = cut(2, -2, -5, 10, 65, 10);
const FINE = cut(2, -3.1, -5, 10, 65, 10);
const SLOT = cut(2, -4.1, 20, -5, 20, 45);
const STEP = cut(1, -1.9, -8, 1, 68, 1);
const nc = (body: string, no = 1): string => `%\nO${no}\n${body}M30\n%\n`;
const one = (...parts: string[]): string => nc(TOOLS + HEAD + parts.join(''));
const inch = (t: string): string => t.replace(/([XYZ])(-?[\d.]+)/g, (_, a: string, v: string) => `${a}${(Number(v) / 25.4).toFixed(7)}`);

/** 연 문서에 물림을 더해 간다: 파일은 [글, 쪽], 나눌 자리는 그 파일의 글에서 그 줄 */
class List {
  turns: Turns = [null];
  first: ShapeDoc | null = null;
  readonly d: ShapeDoc;
  constructor(text: string, private readonly part = PART) {
    this.d = read(text);
  }
  /** 손대지 않은 자리에 놓는다. 제 자리에 놓이는 것은 소재의 가운데 대신 손으로 셈한 자리에 */
  private put(s: Setup): Setup {
    this.turns.push(s);
    settleIn(this.turns, s, LEAD.pose);
    return s;
  }
  file(text: string, side: 'top' | 'low' | 'side' = 'low'): Setup {
    const doc = read(text);
    return this.put(newSetup({ doc, whole: doc, title: 'a.nc', under: side === 'low', across: side === 'side' }));
  }
  /** from의 파일을 그 글의 줄들에서 나눈다(null = 연 문서) */
  cut(from: Setup | null, line: string | RegExp, order?: number[]): Setup[] {
    const nc = (from ? from.whole! : this.d).nc!;
    const text = (l: number): string => sourceLine(nc.source, l).trim();
    const rows = splitRows(nc).filter((r) => (typeof line === 'string' ? text(r.line) === line : line.test(text(r.line))));
    const made = (order ?? rows.map((_, k) => k)).map((k) => this.at(from, rows[k]!));
    this.turns = inOrder(this.turns);
    alternate(this.turns, { nc: this.d.nc!, ...LEAD });
    return made;
  }
  private at(from: Setup | null, r: SplitRow): Setup {
    const { nc } = from ? from.whole! : this.d;
    const doc = r.move < 0 ? { ...this.d, nc: lowerOf(read(new TextDecoder().decode(nc!.source.bytes), r.line).nc!, nc!) } : null;
    return this.put(newSetup({ doc, ...(from ? { of: from } : {}), split: { kind: r.kind, line: r.line, nth: r.nth, of: r.of, move: r.move, typed: r.line, text: sourceLine(nc!.source, r.line), sure: false } }));
  }
  /** 답: 자리마다 [쪽, 부피, 깊이, 물림(쪽만)과 줄의 글] */
  judge(): { says: string[]; all: string; why: string } {
    for (const from of [null, ...this.turns.filter((s): s is Setup => !!s && sourceOf(s) === s)]) {
      const whole = from ? from.whole! : this.d;
      const [turns, first] = carve(whole, this.turns, (l) => sourceLine(whole.nc!.source, l), from);
      this.turns = turns;
      if (from) from.doc = first ?? whole;
      else this.first = first;
    }
    for (const s of this.turns) {
      if (!s || s.like !== undefined) continue;
      const f = s.doc!.nc!.units === 'inch' ? 25.4 : 1;
      s.shift = (s.pose.up === 1 ? [0, 40, -20] : s.pose.up === 5 ? [0, 20, 0] : [0, 0, -40]).map((v) => v / f);
    }
    const on = placed(this.turns, { nc: this.d.nc!, ...LEAD });
    const place: GoalPlace = { first: this.first, unit: 'mm', tol: 0.05, ...LEAD, ...on };
    const top = this.first ?? this.d;
    const { turn, more } = goalTurns(top, place);
    const g = goalSetup(top, { ...lookStl(this.part, turn, MAX_GRID_NODES), more: more!.map((m) => boxOf(this.part, m)) }, place, { tools: {}, stock: () => STOCK as never, wcs: (v) => `G${54 + v}`, phone: false, cells: 30 });
    if (!('input' in g.ready)) return { says: [], all: '', why: plainText(g.ready) };
    const { setups, input } = g.ready;
    const run = (input.across ? compareSides : input.flip ? compareFlip : compareShapes)(input, this.part);
    let r = run.next();
    while (!r.done) r = run.next();
    const { places, rapid: _r, probes: _p, ...rest } = r.value.result;
    const round = (_k: string, v: unknown): unknown => (typeof v === 'number' ? Math.round(v * 200) / 200 + 0 : v);
    const says = places.map((p) => {
      const s = p.by && setups?.[p.by[0]];
      const doc = s && (s.of ? on.more[s.of - 1]!.doc.nc! : top.nc!);
      return [`${p.more ? '+' : '-'}${p.across === undefined ? '' : '옆'}${p.side ?? 0}`, p.volume.toFixed(0), p.depth.toFixed(2), s && `${s.name.replace(/^\d+번째 /, '')} ${sourceLine(doc!.source, doc!.moves.line[p.by![1]]!).trim()}`].join(' ');
    });
    return { says, all: JSON.stringify([places.map(({ by: _b, ...p }) => p), rest], round), why: '' };
  }
}
/** 물림마다 다른 파일로 더한 것 */
const apart = (list: [string, 'top' | 'low' | 'side'][], part = PART): List => {
  const l = new List(list[0]![0], part);
  for (const [text, side] of list.slice(1)) l.file(text, side);
  return l;
};
/** 어긋난 것만. 단위가 다른 글은 줄의 수가 다르므로 물림까지만 */
const differ = (name: string, got: List, want: List): unknown[] => {
  const [a, b] = [got.judge(), want.judge()];
  const lines = (x: string[]): string => x.map((t) => (name.includes('인치') ? t.split(')')[0] : t)).sort().join();
  return a.all === b.all && a.all && lines(a.says) === lines(b.says) ? [] : [[name, a, b]];
};
/** 위의 홈은 0.1 깊고, 아래의 홈도 0.1 깊다. 단은 0.1 얕고 홈이 둘로 가른다(손셈: 597차) */
const HAND = ['-0 24', '+1 23', '-1 16', '+1 11'];

describe('더한 파일 안에서 나누기', () => {
  it('더한 파일에 든 물림을 나눈 답은 물림마다 다른 파일로 더한 것과 줄까지 같다', () => {
    const [low, fine] = [SLOT + STEP, FINE];
    const want = apart([[one(ROUGH), 'top'], [one(low), 'low'], [one(fine), 'top']]);
    const bad: unknown[] = [];
    const forms: [string, string, string | RegExp][] = [
      ['멈춤', one(low, 'M0 (FLIP)\n', fine), 'M0 (FLIP)'],
      ['멈춤과 모르는 좌표계', one(low, 'M0 (FLIP)\nG55\n', fine), 'M0 (FLIP)'],
      ['원점을 아는 좌표계', nc(`${TOOLS}G10 L2 P1 X-300 Y-200 Z-100\nG10 L2 P2 X-250 Y-230 Z-90\n${HEAD}${low}M0 (FLIP)\nG55\n${fine}`), 'M0 (FLIP)'],
      ['끝난 뒤의 프로그램', one(low) + nc(TOOLS + HEAD + fine, 2), 'O2'],
      ['인치로 바뀜', one(low, 'M0 (FLIP)\nG20\n', inch(fine)), 'M0 (FLIP)'],
    ];
    for (const [name, text, at] of forms) {
      const l = new List(one(ROUGH));
      const [s] = l.cut(l.file(text), at);
      // 아래를 깎는 파일이므로 다음 토막은 위에서 깎고, 연 문서와 같은 자리에 놓인다
      if (!s || s.under || s.like !== null) bad.push([name, '위에서 깎지 않음', s?.under, s?.like]);
      bad.push(...differ(name, l, want));
    }
    // 더한 파일 하나에 셋: 아래 → 위 → 아래. 마지막 토막은 그 파일의 첫 토막과 같은 자리다
    const three = new List(one(ROUGH));
    const file = three.file(one(SLOT, 'M0 (A)\n', FINE, 'M0 (B)\n', STEP));
    const [, last] = three.cut(file, /^M0/, [1, 0]);
    expect([three.turns.map((s) => s && [s.under, s.split?.text ?? ''].join()), three.turns[3]!.like === file, last!.like]).toEqual([[null, 'true,', 'false,M0 (A)', 'true,M0 (B)'], true, null]);
    bad.push(...differ('셋', three, apart([[one(ROUGH), 'top'], [one(SLOT), 'low'], [one(FINE), 'top'], [one(STEP), 'low']])));
    // 연 문서도 나누고 더한 파일도 나눈다
    const both = new List(one(ROUGH, 'M0 (FLIP)\n', SLOT));
    both.cut(null, 'M0 (FLIP)');
    both.cut(both.file(one(FINE, 'M0 (FLIP)\n', STEP), 'top'), 'M0 (FLIP)');
    bad.push(...differ('둘 다', both, apart([[one(ROUGH), 'top'], [one(SLOT), 'low'], [one(FINE), 'top'], [one(STEP), 'low']])));
    expect(bad).toEqual([]);
    expect(want.judge().says.map((t) => t.split(' ').slice(0, 2).join(' '))).toEqual(HAND);
  });

  it('뒤집지 않은 멈춤이면 같은 쪽을 골라 이어 깎고, 나누지 않은 파일과 답이 같다', () => {
    const bad: unknown[] = [];
    for (const [name, text] of [['그대로', one(SLOT, 'M0\n', STEP)], ['원점을 아는 다른 좌표계', nc(`${TOOLS}G10 L2 P1 X-300 Y-200 Z-100\nG10 L2 P2 X-290 Y-195 Z-98\n${HEAD}${SLOT}M0\nG55\n${cut(1, -3.9, -18, -4, 58, -4)}`)]] as const) {
      const [l, whole] = [0, 1].map(() => {
        const x = new List(one(ROUGH, FINE));
        x.file(text);
        return x;
      }) as [List, List];
      const [s] = l.cut(l.turns[1]!, 'M0');
      Object.assign(s!, { side: true, under: true });
      settleIn(l.turns, s!, LEAD.pose);
      if (joinedTo(l.turns, s!) !== l.turns[1]) bad.push([name, '이어 깎지 않음']);
      const [a, b] = [l.judge(), whole.judge()];
      if (a.all !== b.all || !a.says.length) bad.push([name, a, b]);
    }
    expect(bad).toEqual([]);
  });

  it('옆을 깎는 파일의 다음 토막은 뒷면이고, 쪽을 고르면 그 뒤의 손대지 않은 토막이 따라간다', () => {
    const side = (z: number): string => cut(2, z, -5, 10, 65, 10);
    const top = one(cut(2, -3, -5, 20, 65, 20));
    const l = new List(top, SIDED);
    const file = l.file(one(side(-6), 'M0\n', side(-3)), 'side');
    const [s] = l.cut(file, 'M0');
    expect([file.pose.up, s!.across, s!.back, s!.pose.up]).toEqual([5, true, true, 4]);
    const want = apart([[top, 'top'], [one(side(-6)), 'side'], [one(side(-3)), 'side']], SIDED);
    Object.assign(want.turns[2]!, { pose: { ...s!.pose } });
    const [a, b] = [l, want].map((x) => x.judge()) as [ReturnType<List['judge']>, ReturnType<List['judge']>];
    expect([a.why, a.all === b.all, a.says]).toEqual(['', true, []]);
    // 연 문서를 돌리면 뒷면도 따라 돈다
    s!.side = true;
    [s!.under, s!.across, s!.back] = [true, false, false];
    settleIn(l.turns, s!, LEAD.pose);
    expect([s!.pose.up, placeOf(l.turns, s!, { nc: l.d.nc!, ...LEAD }).pose.up]).toEqual([1, 1]);
  });

  it('같은 파일의 토막끼리는 파일에 적힌 차례를 지키고, 다른 파일의 물림과는 자리를 바꿀 수 있다', () => {
    const l = new List(one(ROUGH, 'M0\n', SLOT));
    const a = l.file(one(STEP, 'M0\n', FINE));
    const b = l.file(one(FINE), 'top');
    const [cutA] = l.cut(a, 'M0');
    const [cutDoc] = l.cut(null, 'M0');
    // 처음에는 더한 차례다(화면은 나눈 토막을 그 파일 바로 뒤에 넣는다)
    expect(l.turns).toEqual([null, a, b, cutA, cutDoc]);
    expect([0, 1, 2, 3].map((k) => canSwap(l.turns, k))).toEqual([true, true, true, true]);
    // 어떻게 섞어도 파일마다의 차례는 그대로다
    expect(inOrder([cutDoc!, cutA!, null, b, a])).toEqual([null, a, cutDoc, b, cutA]);
    expect([canSwap([a, cutA!], 0), canSwap([null, cutDoc!], 0), canSwap([cutDoc!, cutA!], 0)]).toEqual([false, false, true]);
    expect([null, a, b, cutA!, cutDoc!].map(sourceOf)).toEqual([null, a, b, a, null]);
  });
});
