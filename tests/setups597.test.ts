/**
 * 597차: 셋 넘게 물려 깎는 부품을 목표 모양과 견주기(src/app/setups.ts · shape-setup.ts · sim/shape.ts credit).
 *
 * 같은 일을 물림마다 다른 파일로 적은 것, 한 파일에 이어 적고 여러 자리에서 나눈 것, 같은 쪽을 하나로 합친 것의 답이 줄마다 같아야 하고, 그 답은 손으로 셈한 부피다.
 * 부품은 596차와 같은 60 × 40 × 20 판: 위에 X로 가로지른 홈(y 8~12, 깊이 3), 아래에 Y로 가로지른 홈(x 18~22, 깊이 4)과 y 34 너머의 단(깊이 2).
 * 위쪽 홈은 황삭(깊이 2)과 정삭(깊이 3.1)으로 나누고, 아래는 홈(4.1)과 단(1.9)으로 나눈다. X축을 축으로 뒤집은 물림의 좌표는 (x, 40 − y, −z − 20)이다
 */
import { describe, expect, it } from 'vitest';
import { plainText } from '../src/app/filetext';
import { parseForView } from '../src/app/payload';
import { alternate, carve, canSwap, inOrder, joinedTo, placed, refit, release, seatOf, settleIn, takePlace, type Setup } from '../src/app/setups';
import { goalSetup, goalTurns, type GoalPlace, type GoalSeat, type ShapeDoc } from '../src/app/shape-setup';
import { lowerOf, splitLine, splitRows, type SplitRow } from '../src/app/split';
import { chainNcFiles } from '../src/index';
import { compareFlip } from '../src/sim/flip';
import { MAX_GRID_NODES } from '../src/sim/grid';
import type { SimBox } from '../src/sim/setup';
import { compareShapes } from '../src/sim/shape';
import { boxOf, lookStl, readStl } from '../src/sim/target';
import { sourceLine } from '../src/text';
import { binary, boxes } from './stl-parts';

const read = (t: string, name = 'a.nc', from?: number): ShapeDoc => {
  const r = parseForView(name, new TextEncoder().encode(t), from ? { from } : {});
  return { nc: r.nc!, mpr: null, scene: r.scene };
};
const PART = readStl(binary(boxes([[0, 0, -20, 60, 40, 0, 1], [0, 8, -3, 60, 12, 0, 0], [18, 0, -20, 22, 40, -16, 0], [0, 34, -20, 60, 40, -18, 0]])));
const STOCK = { min: [0, 0, -20], max: [60, 40, 0] } as unknown as SimBox;
const LEAD = { pose: { up: 0, turn: 0 }, shift: [0, 0, 0] };
const LOW = { pose: { up: 1, turn: 0 }, shift: [0, 40, -20] };
type Turns = (Setup | null)[];
const setup = (of: Partial<Setup>): Setup => ({ files: [], split: null, no: 0, title: '', job: null, doc: null, error: null, under: false, piece: { o: [0, 0, 0], f: 1 }, pose: { up: 0, turn: 0 }, follow: false, shift: [0, 0, 0], fresh: false, ...of });
/** 목록에 물림을 넣고 손대지 않은 자리에 놓는다(아래의 처음 것은 LOW) */
function put(turns: Turns, s: Setup): Setup {
  turns.push(s);
  settleIn(turns, s, LEAD.pose);
  if (s.like === undefined) [s.pose, s.shift, s.fresh] = [LOW.pose, LOW.shift.map((v) => (s.doc?.nc?.units === 'inch' ? v / 25.4 : v)), false];
  return s;
}

interface Got {
  /** 자리마다 [더함(+) · 파먹음(−)과 쪽, 부피, 깊이, 물림과 줄의 글] */
  says: (string | number)[][];
  all: string;
  doubts: string[];
  why: string;
  seats: GoalSeat[];
}
function judge(d: ShapeDoc, turns: Turns, first: ShapeDoc | null = null, given = true, lead = LEAD, tools = {}): Got {
  const on = placed(turns, { nc: d.nc!, ...lead });
  const place: GoalPlace = { first, unit: 'mm', tol: 0.05, ...lead, ...on };
  const top = first ?? d;
  const { turn, more } = goalTurns(top, place);
  const g = goalSetup(top, { ...lookStl(PART, turn, MAX_GRID_NODES), ...(more ? { more: more.map((m) => boxOf(PART, m)) } : {}) }, place, { tools, stock: () => (given ? STOCK : null), wcs: (v) => `G${54 + v}`, phone: false, cells: 40 });
  if (!('input' in g.ready)) return { says: [], all: '', doubts: [], why: plainText(g.ready), seats: g.more ?? [] };
  const { setups, doubts, input } = g.ready;
  const run = (input.flip ? compareFlip : compareShapes)(input, PART);
  let r = run.next();
  while (!r.done) r = run.next();
  // probes는 살핌 점의 수라 답이 아니다(길을 나누면 끝점이 하나 는다)
  const { places, rapid: _r, probes: _p, ...rest } = r.value.result;
  const by = (p: (typeof places)[number]): string => {
    if (!setups) return '하나';
    if (!p.by) return '없음';
    const s = setups[p.by[0]]!;
    const nc = s.of ? on.more[s.of - 1]!.doc.nc! : top.nc!;
    return `${s.name} ${sourceLine(nc.source, nc.moves.line[p.by[1]]!).trim()}`;
  };
  // inch로 적은 물림의 소수 끝자리까지는 같지 않다
  const round = (_k: string, v: unknown): unknown => (typeof v === 'number' ? Math.round(v * 200) / 200 + 0 : v);
  return {
    says: places.map((p) => [`${p.more ? '+' : '-'}${['위', '아래', '뚫을 곳'][p.side ?? 0]}`, Math.round(p.volume * 10) / 10, Math.round(p.depth * 100) / 100, by(p)]),
    all: JSON.stringify([places.map(({ by: _b, ...p }) => p), rest], round),
    doubts: doubts.map((x) => plainText(x.text)),
    why: '',
    seats: g.more ?? [],
  };
}

const TOOLS = '(T1 D=10. CR=0. - FLAT END MILL)\n(T2 D=4. CR=0. - FLAT END MILL)\n';
const HEAD = 'G21 G90 G17 G54\n';
const cut = (t: number | null, z: number | string, x0: number, y0: number, x1: number, y1: number): string => `${t ? `T${t} M6\n` : ''}G0 X${x0} Y${y0}\nZ5\nG1 Z${z} F200\nG1 X${x1} Y${y1}\nG0 Z5\n`;
const ROUGH = cut(2, -2, -5, 10, 65, 10);
const FINE = cut(2, -3.1, -5, 10, 65, 10);
const SLOT = cut(2, -4.1, 20, -5, 20, 45);
const STEP = cut(1, -1.9, -8, 1, 68, 1);
const inch = (t: string): string => t.replace(/([XYZ])(-?[\d.]+)/g, (_, a: string, v: string) => `${a}${(Number(v) / 25.4).toFixed(7)}`);
const nc = (body: string, no = 1): string => `%\nO${no}\n${body}M30\n%\n`;
const heid = (body: string): string => `BEGIN PGM A MM\nBLK FORM 0.1 Z X+0 Y+0 Z-20\nBLK FORM 0.2 X+60 Y+40 Z+0\n${body}M30\nEND PGM A MM\n`;
const hcut = (t: number, z: number, x0: number, y0: number, x1: number, y1: number): string => {
  const s = (v: number): string => (v < 0 ? String(v) : `+${v}`);
  return `TOOL CALL ${t} Z S2000\nL X${s(x0)} Y${s(y0)} Z+5 R0 FMAX\nL Z${s(z)} F200\nL X${s(x1)} Y${s(y1)}\nL Z+50 R0 FMAX\n`;
};
const HTABLE = { '1': { kind: 'flat', diameter: 10 }, '2': { kind: 'flat', diameter: 4 } };
/** 위의 홈은 0.1 깊고(4 × 60 × 0.1), 아래의 홈도 0.1 깊다(4 × 34 × 0.1 + 단 안의 4 × 6 × 0.1). 단은 0.1 얕고 홈이 둘로 가른다(6 × 38 × 0.1, 6 × 18 × 0.1) */
const HAND: [string, number][] = [['-위', 24], ['+아래', 22.8], ['-아래', 16], ['+아래', 10.8]];

/** 한 갈래: 물림마다의 파일(아래쪽이면 true), 한 파일에 이어 적은 글과 나눌 자리의 줄, 같은 쪽을 합친 두 파일 */
interface Case {
  files: [string, boolean][];
  one: string;
  at: string | RegExp;
  name?: string;
  tools?: object;
}
const flat = (bodies: [string, boolean][], join = 'M0 (FLIP)\n'): Case => ({ files: bodies.map(([b, u]) => [nc(TOOLS + HEAD + b), u]), one: nc(TOOLS + HEAD + bodies.map(([b]) => b).join(join)), at: join.trim() });
const utf = (t: string): { name: string; bytes: Uint8Array } => ({ name: 'a.h', bytes: new TextEncoder().encode(t) });
const H = [hcut(2, -2, -5, 10, 65, 10), hcut(2, -4.1, 20, -5, 20, 45) + hcut(1, -1.9, -8, 1, 68, 1), hcut(2, -3.1, -5, 10, 65, 10)];
const CASES: Record<string, Case> = {
  '위 → 아래 → 위': flat([[ROUGH, false], [SLOT + STEP, true], [FINE, false]]),
  '위 → 위 → 아래(뒤집지 않은 멈춤)': flat([[ROUGH, false], [FINE, false], [SLOT + STEP, true]]),
  '위 → 아래 → 위 → 아래': flat([[ROUGH, false], [SLOT, true], [FINE, false], [STEP, true]]),
  '물림마다 다른 좌표계': {
    files: [[nc(TOOLS + HEAD + ROUGH), false], [nc(`${TOOLS}G21 G90 G17 G55\n${SLOT}${STEP}`), true], [nc(`${TOOLS}G21 G90 G17 G56\n${FINE}`), false]],
    one: nc(`${TOOLS}${HEAD}${ROUGH}M0 (FLIP)\nG55\n${SLOT}${STEP}M0 (FLIP)\nG56\n${FINE}`),
    at: 'M0 (FLIP)',
  },
  '원점의 값을 아는 좌표계': {
    files: [[nc(TOOLS + HEAD + ROUGH), false], [nc(`${TOOLS}G21 G90 G17 G55\n${SLOT}${STEP}`), true], [nc(`${TOOLS}G21 G90 G17 G54\n${FINE}`), false]],
    one: nc(`${TOOLS}G10 L2 P1 X-300 Y-200 Z-100\nG10 L2 P2 X-250 Y-230 Z-90\n${HEAD}${ROUGH}M0 (FLIP)\nG55\n${SLOT}${STEP}M0 (FLIP)\nG54\n${FINE}`),
    at: 'M0 (FLIP)',
  },
  '단위가 섞임': {
    files: [[nc(TOOLS + HEAD + ROUGH), false], [nc(`(T1 D=${10 / 25.4} CR=0. - FLAT END MILL)\n(T2 D=${4 / 25.4} CR=0. - FLAT END MILL)\nG20 G90 G17 G54\n${inch(SLOT + STEP)}`), true], [nc(TOOLS + HEAD + FINE), false]],
    one: nc(`${TOOLS}${HEAD}${ROUGH}M0 (FLIP)\nG20\n${inch(SLOT + STEP)}M0 (FLIP)\nG21\n${FINE}`),
    at: 'M0 (FLIP)',
  },
  'M30 뒤에 이어진 프로그램': {
    files: [[nc(TOOLS + HEAD + ROUGH), false], [nc(TOOLS + HEAD + SLOT + STEP), true], [nc(TOOLS + HEAD + FINE), false]],
    one: nc(TOOLS + HEAD + ROUGH) + nc(TOOLS + HEAD + SLOT + STEP, 2) + nc(TOOLS + HEAD + FINE, 3),
    at: /^O[23]$/,
  },
  'LinuxCNC의 팔레트 멈춤': {
    files: ([[ROUGH, false], [SLOT + STEP, true], [FINE, false]] as [string, boolean][]).map(([b, u]) => [`${TOOLS}${HEAD}G64 P0.01\n#<deep> = 1\n${b}M2\n`, u]),
    one: `${TOOLS}${HEAD}G64 P0.01\n#<deep> = 1\n${[ROUGH, SLOT + STEP, FINE].join('M60\n')}M2\n`,
    at: 'M60',
    name: 'a.ngc',
  },
  'Heidenhain STOP': { files: H.map((b, k) => [heid(b), k === 1]), one: heid(H.join('STOP\n')), at: 'STOP', name: 'a.h', tools: HTABLE },
  'Heidenhain 세 파일을 차례로 이음': { files: H.map((b, k) => [heid(b), k === 1]), one: new TextDecoder().decode(chainNcFiles(H.map((b) => [utf(heid(b))]))), at: 'BEGIN PGM A MM', name: 'a.h', tools: HTABLE },
};

/** 물림마다 다른 파일 */
function asFiles(files: Case['files'], c: Partial<Case> = {}, order = files.map((_, k) => k)): Got {
  const docs = files.map(([t]) => read(t, c.name));
  const turns: Turns = [null];
  const list = files.map(([, under], k) => (k ? put(turns, setup({ doc: docs[k]!, under })) : null));
  return judge(docs[0]!, order.map((k) => list[k]!), null, !c.name?.endsWith('.h'), LEAD, c.tools);
}
/** 한 파일을 여러 자리에서 나눔 */
function asOne(c: Case, under: (k: number) => boolean): Got | string {
  const d = read(c.one, c.name);
  const text = c.one.split('\n');
  const rows = splitRows(d.nc!).filter((r) => (typeof c.at === 'string' ? text[r.line] === c.at : c.at.test(text[r.line]!)));
  if (rows.length !== c.files.length - 1) return `나눌 자리 ${rows.length}곳: ${JSON.stringify(splitRows(d.nc!))}`;
  return judge(...cutAll(d, c, rows, under), !c.name?.endsWith('.h'), LEAD, c.tools);
}
function cutAll(d: ShapeDoc, c: Pick<Case, 'one' | 'name'>, rows: readonly SplitRow[], under: (k: number) => boolean): [ShapeDoc, Turns, ShapeDoc | null] {
  const textOf = (l: number): string => sourceLine(d.nc!.source, l);
  const turns: Turns = [null];
  rows.forEach((r, k) => {
    const doc = r.move < 0 ? { ...d, nc: lowerOf(read(c.one, c.name, r.line).nc!, d.nc!) } : null;
    put(turns, setup({ doc, under: under(k + 1), split: { kind: r.kind, line: r.line, nth: r.nth, of: r.of, move: r.move, typed: r.line, text: textOf(r.line), sure: false } }));
  });
  const [now, first] = carve(d, turns, textOf);
  // 나누고 나서야 단위를 안다
  for (const s of now) if (s?.under && s.like === undefined && s.doc!.nc!.units === 'inch') s.shift = LOW.shift.map((v) => v / 25.4);
  return [d, now, first];
}
const volumes = (g: Got): (string | number)[][] => g.says.map(([k, v]) => [k!, v!]);
const near = HAND.map(([k, v]) => [k, expect.closeTo(v, 0)]);

describe('셋 넘게 물려 깎는 부품', () => {
  it('물림마다 다른 파일 = 한 파일을 여러 자리에서 나눈 것 = 같은 쪽을 합친 것이고, 손으로 셈한 부피다', () => {
    const bad: unknown[] = [];
    let seen = 0;
    for (const [name, c] of Object.entries(CASES)) {
      const files = asFiles(c.files, c);
      const one = asOne(c, (k) => c.files[k]![1]);
      // 합친 것: 위쪽 물림의 글을 잇고 아래쪽도 잇는다(머리말은 두 번 적어도 같은 뜻이다)
      if (typeof one === 'string') bad.push([name, one]);
      else {
        if (one.all !== files.all) bad.push([name, '한 파일을 나눈 것이 다름', one.says, files.says, one.why]);
        if (JSON.stringify(one.says) !== JSON.stringify(files.says)) bad.push([name, '물림이나 줄이 다름', one.says, files.says]);
      }
      try {
        expect(volumes(files)).toEqual(near);
      } catch {
        bad.push([name, '손셈과 다름', files.says, files.why]);
      }
      seen++;
    }
    const all = [ROUGH + FINE, SLOT + STEP].map((b) => nc(TOOLS + HEAD + b));
    const two = asFiles([[all[0]!, false], [all[1]!, true]]);
    const same = Object.entries(CASES).filter(([, c]) => !c.name && !c.one.includes('G20')).map(([name, c]) => [name, asFiles(c.files, c).all === two.all]);
    expect([bad, seen, same.filter(([, ok]) => !ok), same.length]).toEqual([[], 10, [], 6]);
  });

  it('줄마다 어느 물림의 몇째 줄인지 적는다: 파먹은 곳은 깎은 물림, 남은 살은 마지막으로 깎은 물림. 둘이면 적지 않는다', () => {
    const c = CASES['위 → 아래 → 위 → 아래']!;
    expect(asFiles(c.files).says.map((r) => r[3])).toEqual(['3번째 물림(위) G1 X65 Y10', '4번째 물림(아래) G1 X68 Y1', '2번째 물림(아래) G1 X20 Y45', '4번째 물림(아래) G1 X68 Y1']);
    // 황삭이 정삭보다 깊으면 파먹은 것은 황삭이다. 정삭이 얕으면 남은 살은 정삭의 것이다
    const deep = asFiles([[nc(TOOLS + HEAD + cut(2, -3.2, -5, 10, 65, 10)), false], [nc(TOOLS + HEAD + FINE), false], [nc(TOOLS + HEAD + SLOT + STEP), true]]);
    expect(deep.says.find((r) => r[0] === '-위')).toEqual(['-위', expect.closeTo(48, 0), 0.2, '1번째 물림(위) G1 X65 Y10']);
    const thin = asFiles([[nc(TOOLS + HEAD + ROUGH), false], [nc(TOOLS + HEAD + cut(2, -2.8, -5, 10, 65, 10)), false], [nc(TOOLS + HEAD + SLOT + STEP), true]]);
    expect(thin.says.find((r) => r[0] === '+위')).toEqual(['+위', expect.closeTo(48, 0), 0.2, '2번째 물림(위) G1 X65 Y10']);
    // 깎지 않은 홈 옆을 지난 이동이 없다
    const none = asFiles([[nc(TOOLS + HEAD + ROUGH), false], [nc(TOOLS + HEAD + FINE), false], [nc(TOOLS + HEAD + STEP), true]]);
    expect(none.says.filter((r) => r[3] === '없음').map((r) => r[0])).toEqual(['+아래']);
    // 같은 쪽을 깎았어도 남은 곳에서 먼 이동은 적지 않는다
    const far = asFiles([[nc(TOOLS + HEAD + ROUGH), false], [nc(TOOLS + HEAD + FINE), false], [nc(TOOLS + HEAD + cut(2, -1.5, 4, 16, 16, 16)), true]]);
    expect(far.says.filter((r) => r[0] === '+아래')).toEqual([['+아래', expect.any(Number), 4, '없음']]);
    // 물림이 위 하나와 아래 하나면 전과 같이 적지 않는다
    expect([...new Set(asFiles([[nc(TOOLS + HEAD + ROUGH + FINE), false], [nc(TOOLS + HEAD + SLOT + STEP), true]]).says.map((r) => r[3]))]).toEqual(['하나']);
  });

  it('차례를 바꾸거나, 같은 파일을 두 번 더하거나, 가운데 물림이 비어도 답이 같다', () => {
    const { files } = CASES['위 → 아래 → 위 → 아래']!;
    const want = asFiles(files).all;
    const empty: [string, boolean] = [nc(`${TOOLS}${HEAD}T1 M6\nG0 X0 Y0 Z50\n`), true];
    const orders = [[1, 0, 2, 3], [3, 2, 1, 0], [1, 3, 0, 2]];
    expect(orders.map((o) => asFiles(files, {}, o).all === want)).toEqual([true, true, true]);
    expect([asFiles([...files, files[1]!]).all === want, asFiles([...files, files[2]!]).all === want]).toEqual([true, true]);
    const hole = asFiles([files[0]!, files[1]!, empty, ...files.slice(2)]);
    expect([hole.all === want, hole.doubts.filter((t) => t.includes('빼고'))]).toEqual([true, ['3번째 물림(아래) · 깎는 이동이 없어 빼고 견줬습니다.']]);
    // 빈 물림을 뺀 뒤에도 번호는 목록의 차례다
    expect(hole.says[0]![3]).toBe('4번째 물림(위) G1 X65 Y10');
  });

  it('공구 표는 물림마다 제 것이다', () => {
    const swapped = '(T1 D=4. CR=0. - FLAT END MILL)\n(T2 D=10. CR=0. - FLAT END MILL)\n';
    const flip = (t: string): string => t.replace(/T([12]) M6/g, (_, n: string) => `T${3 - Number(n)} M6`);
    const { files } = CASES['위 → 아래 → 위']!;
    const mixed = asFiles([files[0]!, [nc(swapped + HEAD + flip(SLOT + STEP)), true], files[2]!]);
    expect(mixed.all).toBe(asFiles(files).all);
  });

  it('뒤집지 않은 멈춤으로 나눈 토막은 같은 쪽을 고르면 나누지 않은 것과 답이 같다', () => {
    const bad: unknown[] = [];
    const forms: Record<string, string> = {
      '좌표계가 같음': nc(`${TOOLS}${HEAD}${ROUGH}M0\n${FINE}M1\n${cut(null, -1, -5, 30, 65, 30)}`),
      '원점을 아는 다른 좌표계': nc(`${TOOLS}G10 L2 P1 X-300 Y-200 Z-100\nG10 L2 P2 X-290 Y-195 Z-98\n${HEAD}${ROUGH}M0\nG55\n${cut(2, -5.1, -15, 5, 55, 5)}M1\nG54\n${cut(2, -1, -5, 30, 65, 30)}`),
      // 물러나지 않고 급속으로 소재를 지나면 그것도 같이 깎는다
      '급속이 소재를 지남': nc(`${TOOLS}${HEAD}${ROUGH.replace(/G0 Z5\n$/, '')}M0\nG0 X30 Y30\nG1 X40 Y30 F200\nM1\n${FINE}`),
    };
    let seen = 0;
    for (const [name, one] of Object.entries(forms))
      // 소재를 정하지 않으면 절삭 범위로 어림한다: 윗면은 나누지 않은 문서의 원점이고, 토막이 쓰는 좌표계의 원점이 아니다
      for (const given of [true, false]) {
        const d = read(one);
        const rows = splitRows(d.nc!).filter((r) => /^M[01]$/.test(one.split('\n')[r.line]!));
        const cuts = judge(...cutAll(d, { one }, rows, () => false), given);
        const whole = judge(d, [null], null, given);
        if (rows.length !== 2 || cuts.all !== whole.all || !whole.says.length) bad.push([name, given, rows.length, cuts.says, whole.says, cuts.why]);
        seen++;
      }
    expect([bad, seen]).toEqual([[], 6]);
  });

  it('옆에서 깎거나 고른 쪽의 반대쪽에서 깎는 물림은 어느 물림인지와 고칠 것을 말한다', () => {
    const { files } = CASES['위 → 아래 → 위']!;
    const aside = (under: boolean): string => {
      const turns: Turns = [null];
      put(turns, setup({ doc: read(files[1]![0]), under: true }));
      const s = put(turns, setup({ doc: read(files[2]![0]), under }));
      [s.like, s.pose, s.shift] = [undefined, { up: 2, turn: 0 }, [0, 0, 0]];
      return judge(read(files[0]![0]), turns).why;
    };
    const WHY = '위나 아래가 아니라 옆에서 깎습니다. 옆에서 깎는 물림은 함께 견줄 수 없습니다. 위로 올 면을 고치거나 이 물림을 빼십시오.';
    expect([aside(false), aside(true)]).toEqual([`3번째 물림(위) · ${WHY}`, `3번째 물림(아래) · ${WHY}`]);
    // 아래에서 깎는다고 골라 놓고 위로 올 면은 위에서 깎는 것과 같다
    const d = read(files[0]![0]);
    const turns: Turns = [null];
    put(turns, setup({ doc: read(files[1]![0]), under: true }));
    const wrong = put(turns, setup({ doc: read(files[2]![0]), under: true }));
    [wrong.like, wrong.pose, wrong.shift] = [undefined, LEAD.pose, LEAD.shift];
    expect(judge(d, turns).why).toBe('3번째 물림(아래) · 고른 쪽의 반대쪽에서 깎습니다. 깎는 쪽이나 위로 올 면을 고치십시오.');
  });
});

describe('물림의 목록(setups.ts)', () => {
  const doc = read(nc(TOOLS + HEAD + ROUGH));
  const lead = { nc: doc.nc!, ...LEAD };
  const split = (move: number, line = 0): Setup['split'] => ({ kind: 0, line, nth: 0, of: 1, move, typed: line, text: '', sure: false });

  it('이 문서의 토막은 파일에 적힌 차례로 놓고, 토막끼리는 차례를 바꾸지 못한다', () => {
    const [a, b, f, n] = [setup({ split: split(8) }), setup({ split: split(3) }), setup({}), setup({ split: split(-1, 40) })];
    expect(inOrder([n, f, a, null, b])).toEqual([null, f, b, a, n]);
    const l = inOrder([null, a, f, b]);
    expect([0, 1, 2, 3].map((k) => canSwap(l, k))).toEqual([false, true, true, false]);
  });

  it('따라가던 물림을 빼거나 쪽을 바꿔도 남은 물림이 놓인 자리는 그대로다', () => {
    const turns: Turns = [null];
    const [a, b, c] = [1, 2, 3].map(() => put(turns, setup({ doc, under: true }))) as [Setup, Setup, Setup];
    expect([a.like, b.like === a, c.like === a]).toEqual([undefined, true, true]);
    a.shift = [1, 2, 3];
    const before = placed(turns, lead).more.slice(1).map((m) => [m.pose, m.shift]);
    release(turns, a, lead);
    const left = turns.filter((x) => x !== a);
    expect([b.like, c.like === b, placed(left, lead).more.map((m) => [m.pose, m.shift])]).toEqual([undefined, true, before]);
    // 제 값으로 바꾸면 그 값에서 시작한다
    takePlace(left, c, lead);
    expect([c.like, c.shift]).toEqual([undefined, [1, 2, 3]]);
  });

  it('다른 파일이면 그 파일이 쓰는 좌표계의 원점으로, 이어 깎는 토막이면 앞 토막에 맞춰 놓는다', () => {
    const moved = read(nc(`${TOOLS}G10 L2 P2 X100 Y50 Z0\nG21 G90 G17 G55\n${FINE}`));
    const turns: Turns = [null];
    const s = put(turns, setup({ doc: moved }));
    expect([s.like, joinedTo(turns, s), judge(doc, turns).all === judge(read(nc(TOOLS + HEAD + ROUGH + FINE)), [null]).all]).toEqual([null, undefined, true]);
  });

  it('소재를 적지 않은 아래쪽 물림들은 하나로 합친 프로그램처럼 어림해 가운데에 놓는다', () => {
    const [low, mm] = [read(nc(TOOLS + HEAD + SLOT + STEP)), read(nc(TOOLS + HEAD + SLOT))];
    const seat = (...docs: ShapeDoc[]): SimBox => {
      const turns: Turns = [null];
      const [root] = docs.map((d) => put(turns, setup({ doc: d, under: true })));
      const { seats } = judge(doc, turns, null, false);
      return seatOf(turns, root!, seats).stock!;
    };
    const want = seat(low);
    const parts: Record<string, ShapeDoc[]> = {
      '두 파일': [mm, read(nc(TOOLS + HEAD + STEP))],
      'inch로 적은 파일': [mm, read(nc(`(T1 D=${10 / 25.4} CR=0. - FLAT END MILL)\nG20 G90 G17 G54\n${inch(STEP)}`))],
      '원점이 다른 파일': [mm, read(nc(`${TOOLS}G10 L2 P2 X100 Y50 Z0\nG21 G90 G17 G55\n${STEP}`))],
      '위로 물러난 물림이 더 있음': [mm, read(nc(TOOLS + HEAD + STEP)), read(nc(TOOLS + HEAD + cut(1, 2, 0, 20, 60, 20)))],
    };
    const got = Object.entries(parts).map(([name, l]) => [name, seat(...l)]);
    expect(got).toEqual(Object.keys(parts).map((name) => [name, { min: want.min.map((v) => expect.closeTo(v, 4)), max: want.max.map((v) => expect.closeTo(v, 4)) }]));
    // 첫 파일만 보면 홈의 폭뿐이다
    expect([seat(mm).min[0]! > want.min[0]! + 10, want.max[2]]).toEqual([true, 0]);
  });

  it('손대지 않은 토막은 늘 앞 토막의 반대쪽이고, 손댄 토막과 파일은 그대로다', () => {
    const list = (): [Turns, Setup[]] => {
      const l = [3, 8, 12].map((move) => setup({ split: split(move), under: true, follow: true }));
      return [[null, ...l], l];
    };
    const sides = (l: readonly Setup[]): string => l.map((s) => (s.under ? '아래' : '위')).join();
    const [turns, l] = list();
    alternate(turns, lead);
    const first = sides(l);
    // 뒤집지 않은 자리를 같은 쪽으로 고르면 그 뒤의 손대지 않은 토막이 따라 바뀐다
    [l[0]!.under, l[0]!.side] = [false, true];
    alternate(turns, lead);
    const second = sides(l);
    // 사이에 끼운 파일은 세지 않고, 옮길 거리를 정한 토막은 바꾸지 않는다
    const [other, m] = list();
    m[1]!.seat = true;
    const f = setup({ under: true });
    alternate([other[0]!, m[0]!, f, m[1]!, m[2]!], lead);
    expect([first, second, sides(m), f.under]).toEqual(['아래,위,아래', '위,아래,위', '아래,아래,위', true]);
    // 옮길 거리를 손대지 않은 것만 다시 맞춘다
    const [a, b, c] = [setup({}), setup({ seat: true }), setup({ like: null })];
    refit([null, a, b, c]);
    expect([a.fresh, b.fresh, c.fresh]).toEqual([true, false, false]);
  });

  it('다시 읽은 문서에 그 줄이 없으면 까닭을 적고 나머지만 나눈다', () => {
    const one = nc(`${TOOLS}${HEAD}${ROUGH}M0 (A)\n${SLOT}M0 (B)\n${FINE}`);
    const d = read(one);
    const [, turns] = cutAll(d, { one }, splitRows(d.nc!), (k) => k === 1);
    const other = read(one.replace('M0 (A)\n', 'G4 P1\n'));
    const [now, first] = carve(other, turns, (l) => sourceLine(other.nc!.source, l));
    expect(now.map((s) => s && [s.error && plainText(s.error), !!s.doc])).toEqual([null, ['다시 읽은 프로그램에서 나눈 자리를 찾지 못했습니다. 나눌 자리를 다시 고르십시오.', true], [null, true]]);
    expect(first!.nc!.moves.count).toBeGreaterThan(0);
  });

  it('줄로 가는 이동의 번호: 토막의 이동은 문서의 이동을 나눈 자리만큼 민 것이다', () => {
    const one = nc(`${TOOLS}${HEAD}${ROUGH}M0 (A)\n${SLOT}${STEP}M0 (B)\n${FINE}`);
    const d = read(one);
    const [, turns] = cutAll(d, { one }, [...splitRows(d.nc!), splitLine(d.nc!, one.split('\n').indexOf('T1 M6') + 1)!], (k) => k === 1);
    const bad = turns.flatMap((s, k) => (s ? Array.from(s.doc!.nc!.moves.line.slice(0, s.doc!.nc!.moves.count), (l, i) => (l === d.nc!.moves.line[s.split!.move + i] ? [] : [[k, i, l]])).flat() : []));
    expect([bad, turns.length]).toEqual([[], 4]);
  });
});
