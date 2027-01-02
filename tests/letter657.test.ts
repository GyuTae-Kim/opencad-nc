/**
 * 657차: 글자와 번호 새기기(src/stroke-font.ts · craft-letter.ts · craft-letter-check.ts) — 글꼴의 획, 홈의 폭, 번호, 원호를 따라 놓기, 뒤집힌 물림, 지을 수 없는 까닭, 망가진 글을 내지 않는 것. 답은 손셈이다.
 * 무작위 글을 앱의 해석기를 쓰지 않고 깎인 점에서 도로 읽어 견준 것은 README 657차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { makeCraft, type CraftCut, type CraftJob, type CraftPart, type CraftTool } from '../src/craft';
import { checkCraft, type CraftDoc } from '../src/craft-check';
import { planFlip, seeFlip, turnJob, type FlipAsk } from '../src/craft-flip';
import { grooveAt, numberAt, spotsFor, textLong, type LetterDraw } from '../src/craft-letter';
import { writeCraft, type CraftDialect } from '../src/craft-write';
import { distanceTo, lengthOf, pointAt, type Edge } from '../src/rest-curve';
import { fileTool, toolKindFromText } from '../src/sim/tool';
import { LETTERS, THICK, UNITS, glyphOf, strangers, upside } from '../src/stroke-font';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const r3 = (v: number): number => Number(v.toFixed(3)) + 0;
const BLANK = { floor: 0, down: 0.1, side: 0, leave: 0, under: 0, way: 'climb', enter: 'plunge', angle: 0, x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, q: 0, cycle: 'drill', top: null } as const;
/** 60도 V날, 끝의 폭 0.1: 깊이 0.2에서 폭 0.1 + 0.4 × tan 30° = 0.3309 */
const V60: CraftTool = { call: '7', h: null, dia: 6, spin: 12000, feed: 200, plunge: 80, cone: { point: 60, tip: 0.1 } };
const TEXT: LetterDraw = { high: 5, gap: 1, align: -1, turn: 0, arc: null, deep: 0.2, spots: [{ x: 10, y: 10, text: 'A-12' }] };
const words = (d: Partial<LetterDraw> = {}, more: Partial<CraftPart> = {}, tool: Partial<CraftTool> = {}): CraftPart => ({ ...BLANK, kind: 'letter', tool: { ...V60, ...tool }, letter: { ...TEXT, ...d }, ...more });
const jobOf = (...parts: CraftPart[]): CraftJob => ({ stock: { x: 100, y: 60, top: 0, bottom: -10 }, origin: 'corner', safe: 30, gap: 2, clear: 3, mm: 1, parts });
function built(job: CraftJob, dialect: CraftDialect = 'haas', bend?: (c: CraftCut) => void) {
  const got = run(makeCraft(job));
  if (!got.ok) throw new Error(JSON.stringify(got.whys));
  const cut = got.cuts.find((c) => c.letter)!;
  bend?.(cut);
  const made = writeCraft(job, got.cuts, { dialect, inch: false, wcs: 'G54', cool: false });
  const hei = dialect === 'heidenhain';
  const now = parseForView(hei ? 'a.h' : dialect === 'siemens' ? 'a.mpf' : 'a.nc', new TextEncoder().encode(made.text), hei ? undefined : { dialect, lathe: false }).nc as unknown as CraftDoc;
  const seen = run(checkCraft(job, got.cuts, made, { dialect, inch: false, wcs: 'G54', cool: false }, now));
  return { text: made.text, cut, cuts: got.cuts, seen, said: seen.ok ? seen.facts.find((q) => q.said)!.said! : seen.fault };
}
const whys = (...parts: CraftPart[]): string[] => ((r) => (r.ok ? [] : r.whys.map((w) => [w.text, ...w.at.map(r3)].join(' '))))(run(makeCraft(jobOf(...parts))));
const far = (l: readonly Edge[], x: number, y: number): number => l.reduce((q, e) => Math.min(q, distanceTo(e, x, y)), Infinity);
const dots = (l: readonly Edge[]): (readonly [number, number])[] => l.flatMap((e) => Array.from({ length: Math.max(1, Math.ceil(lengthOf(e))) + 1 }, (_, k, all = Math.max(1, Math.ceil(lengthOf(e)))) => pointAt(e, k / all)));

describe('한 줄 글꼴', () => {
  const edges = (c: string): Edge[] => glyphOf(c)!.strokes.flat() as Edge[];
  it('아스키의 기호와 숫자와 영문이 모두 있고, 이어진 획의 끝이 꼭 맞닿는다', () => {
    const ascii = Array.from({ length: 94 }, (_, k) => String.fromCharCode(33 + k));
    expect(strangers(ascii.join('') + '⌀Ø°±')).toEqual([]);
    expect(strangers('가A나€')).toEqual(['가', '나', '€']);
    const off = LETTERS.filter((c) => glyphOf(c)!.strokes.some((l) => l.some((e, k) => (k > 0 && (e.ax !== l[k - 1]!.bx || e.ay !== l[k - 1]!.by)) || (e.r > 0 && Math.abs(Math.hypot(e.bx - e.cx, e.by - e.cy) - e.r) > 1e-9))));
    expect(off).toEqual([]);
  });
  it('이어진 덩어리마다 한붓으로 그릴 수 있는 가장 적은 수의 획으로 적혀 있다', () => {
    /** 획의 끝과, 다른 토막의 가운데에 닿는 데를 꼭짓점으로 세어 갈래의 수가 홀수인 점을 센다 */
    const least = (c: string): number => {
      const all = edges(c);
      const key = (x: number, y: number): string => `${Math.round(x * 50)} ${Math.round(y * 50)}`;
      const ends = new Map<string, readonly [number, number]>();
      for (const e of all) for (const p of [pointAt(e, 0), pointAt(e, 1)]) ends.set(key(...p), p);
      const ways = new Map<string, number>();
      const group = all.map((_, k) => k);
      const root = (k: number): number => (group[k] === k ? k : (group[k] = root(group[k]!)));
      const at = new Map<string, number>();
      for (const [k, e] of all.entries())
        for (const [id, [x, y]] of ends) {
          if (distanceTo(e, x, y) > 0.02) continue;
          const tip = [pointAt(e, 0), pointAt(e, 1)].filter((p) => Math.hypot(p[0] - x, p[1] - y) < 0.02).length;
          ways.set(id, (ways.get(id) ?? 0) + (tip || 2));
          if (at.has(id)) group[root(k)] = root(at.get(id)!);
          else at.set(id, k);
        }
      const odd = new Map<number, number>();
      for (const [id, n] of ways) odd.set(root(at.get(id)!), (odd.get(root(at.get(id)!)) ?? 0) + (n % 2));
      // 가로지르기만 하는 획(x · + · #)은 저마다 한 덩어리로 세도 수가 같다
      return [...odd.values()].reduce((q, n) => q + Math.max(1, n / 2), 0);
    };
    expect(LETTERS.filter((c) => glyphOf(c)!.strokes.length !== least(c)).join('')).toBe('');
  });
  it('어느 두 글자도 높이의 1/20 넘게 다르고, 가장 굵은 획에서도 안이 메워지거나 트인 데가 붙지 않는다', () => {
    const near: string[] = [];
    for (const [i, a] of LETTERS.entries()) for (const b of LETTERS.slice(i + 1)) if (Math.max(...dots(edges(a)).map((p) => far(edges(b), ...p)), ...dots(edges(b)).map((p) => far(edges(a), ...p))) < 1) near.push(a + b);
    expect(near).toEqual([]);
    /** 칸 0.25의 그림에서 [이어진 덩어리, 갇힌 데] */
    const shape = (c: string, r: number): string => {
      const [nx, ny, s] = [Math.ceil((glyphOf(c)!.wide + 10) / 0.25), 160, 0.25];
      const on = new Uint8Array(nx * ny);
      for (let k = 0; k < nx * ny; k++) on[k] = +(far(edges(c), -5 + ((k % nx) + 0.37) * s, -12 + (Math.floor(k / nx) + 0.41) * s) <= r);
      const seen = new Uint8Array(nx * ny);
      const count = [0, 0];
      for (let k = 0; k < nx * ny; k++) {
        if (seen[k]) continue;
        const [todo, mine] = [[k], on[k]!];
        seen[k] = 1;
        let [size, edge] = [0, false];
        while (todo.length) {
          const q = todo.pop()!;
          size++;
          const x = q % nx;
          if (!x || x === nx - 1 || q < nx || q >= nx * (ny - 1)) edge = true;
          for (const w of [x ? q - 1 : -1, x < nx - 1 ? q + 1 : -1, q - nx, q + nx]) if (w >= 0 && w < nx * ny && !seen[w] && on[w] === mine) todo.push(w), (seen[w] = 1);
        }
        // 접한 두 획 사이의 티끌은 세지 않는다
        if (mine) count[0]!++;
        else if (!edge && size > 8) count[1]!++;
      }
      return count.join();
    };
    expect(LETTERS.filter((c) => shape(c, 0.6) !== shape(c, (THICK * UNITS) / 2)).join('')).toBe('');
  });
});

describe('폭과 번호', () => {
  it('홈의 폭: 뾰족한 끝은 끝의 폭 + 2 · 깊이 · tan(각의 반), 볼은 그 깊이의 현', () => {
    expect([grooveAt(V60, 0.2), grooveAt({ dia: 3, cone: { point: 90, tip: 0 } }, 0.25), grooveAt({ dia: 1 }, 0.1), grooveAt({ dia: 1 }, 0.5), grooveAt({ dia: 1 }, 0.8)].map(r3)).toEqual([0.331, 0.5, 0.6, 1, 1]);
  });
  it('번호는 하나씩 오르고, 0으로 시작하게 적으면 자릿수를 지키며, 넘치면 짓지 않는다', () => {
    expect([numberAt('98', 2), numberAt('0098', 2), numberAt('0', 10), numberAt('007', 3), numberAt('098', 902)]).toEqual(['100', '0100', '10', '010', null]);
    const plan = { text: 'SN-{n}', first: '0099', x: 5, y: 6, nx: 2, ny: 2, px: 30, py: 20, by: 'x' } as const;
    expect(spotsFor(plan)!.map((s) => [s.x, s.y, s.text].join(' '))).toEqual(['5 6 SN-0099', '35 6 SN-0100', '5 26 SN-0101', '35 26 SN-0102']);
    expect(spotsFor({ ...plan, by: 'y' })!.map((s) => `${s.x} ${s.y} ${s.say}`)).toEqual(['5 6 PART 1 OF 4 - NO 0099', '5 26 PART 2 OF 4 - NO 0100', '35 6 PART 3 OF 4 - NO 0101', '35 26 PART 4 OF 4 - NO 0102']);
    expect(spotsFor({ ...plan, first: '97', text: '{n}' })!.map((s) => s.text)).toEqual(['97', '98', '99', '100']);
    expect(spotsFor({ ...plan, first: '099', nx: 1000, ny: 1 })).toBeNull();
  });
  it('거꾸로 보면 다른 수가 되는 번호를 안다', () => {
    expect(['0069', '6-9', '88', '8008', '16', 'A69', '66'].map(upside)).toEqual(['6900', null, null, null, null, null, '99']);
  });
});

describe('새기는 길', () => {
  it('넣은 글로 도로 읽히고, 획마다 층을 오가며 내려가고, 한 글 안에서는 낮게 건너간다', () => {
    const { text, cut, said } = built(jobOf(words()));
    expect(said).toEqual(['A-12']);
    // A 둘, 줄표 하나, 1과 2가 하나씩: 다섯 번 내려간다
    expect([cut.letter!.count, cut.letter!.dives, r3(cut.letter!.wide), cut.layers]).toEqual([4, 5, 0.331, 2]);
    const l = text.split('\r\n');
    expect(l.find((t) => t.includes('ENGRAVER'))).toBe('T7 M6 (T7 D6 ENGRAVER TIP=60 FLAT=0.1)');
    const from = l.indexOf('(1 ENGRAVING Z-0.2)');
    expect(l.slice(from + 1, from + 12)).toEqual(['G0 Z2.', 'G1 Z-0.1 F80.', 'G1 X11.75 Y15. F200.', 'G1 X13.5 Y10. F200.', 'G1 Z-0.2 F80.', 'G1 X11.75 Y15. F200.', 'G1 X10. Y10. F200.', 'G0 Z2.', 'G0 X10.525 Y11.5', 'G1 Z-0.1 F80.', 'G1 X12.975 F200.']);
  });
  it('헷갈리는 글자와 점이 저마다 읽힌다. 거울에 비치거나 점이 빠지거나 낮게 건너가거나 한 번에 넣은 글은 내지 않는다', () => {
    const part = words({ spots: [{ x: 10, y: 30, text: '0O1Il|8B5S.,i;' }] });
    for (const d of ['fanuc', 'siemens', 'heidenhain', 'grbl'] as const) expect(built(jobOf({ ...part, tool: { ...part.tool, call: d === 'grbl' ? '0' : '7' } }), d).said).toEqual(['0O1Il|8B5S.,i;']);
    const bent = (f: (s: CraftCut['steps'], c: CraftCut) => void): unknown => built(jobOf(part), 'haas', (c) => (f(c.steps, c), ([c.x, c.y] = [c.steps[0]!.x, c.steps[0]!.y]))).said;
    expect(bent((s) => s.forEach((q) => ((q.x = 60 - q.x), q.arc && (q.arc = { ...q.arc, cx: 60 - q.arc.cx, sweep: -q.arc.sweep }))))).toBe('letter');
    // 마지막 글자(;)의 끝 획을 뺀다
    expect(bent((s) => void s.splice(s.map((q) => q.how).lastIndexOf(0) - 2))).toBe('letter');
    expect(bent((s) => s.forEach((q) => q.how && (q.z = -0.2)))).toBe('step');
    const hop = (s: CraftCut['steps']): number => s.map((q, k) => !q.how && k > 0 && !s[k - 1]!.how).indexOf(true);
    expect(bent((s) => ((k) => s.slice(k - 1, k + 1).forEach((q) => (q.z = -0.05)))(hop(s)))).toBe('drag');
    expect(bent((s) => s.forEach((q) => q.how && (q.z -= 0.05)))).toBe('deep');
    expect(bent((s) => s.forEach((q) => q.how === 2 && (q.feed = 400)))).toBe('state');
  });
  it('원호: 위가 바깥이면 시계 쪽으로, 가운데면 반시계 쪽으로 읽고, 글자마다 제 가운데에서 원에 접한다', () => {
    // 반지름 20의 맨 위(90도)에 가운데로 맞춘 I 셋: 가운데의 I는 곧게 서고, 옆의 것은 밑줄을 따라 1 + 0.3309만큼 떨어진다
    const at = (out: boolean, turn: number): number[][] => {
      const { cut, said } = built(jobOf(words({ align: 0, turn, arc: { r: 20, out }, spots: [{ x: 50, y: 30, text: 'III' }] })));
      expect(said).toEqual(['III']);
      return cut.letter!.lines.map((e) => [e.ax, e.ay, e.bx, e.by].map(r3));
    };
    const a = 1.33094 / 20;
    expect(at(true, 90)).toEqual([-a, 0, a].map((t) => [50 + 20 * Math.sin(t), 30 + 20 * Math.cos(t), 50 + 25 * Math.sin(t), 30 + 25 * Math.cos(t)].map(r3)));
    expect(at(false, 270)).toEqual([-a, 0, a].map((t) => [50 + 20 * Math.sin(t), 30 - 20 * Math.cos(t), 50 + 15 * Math.sin(t), 30 - 15 * Math.cos(t)].map(r3)));
  });
  it('맞춤은 획의 가운데에서 잰다: 글의 길이는 글자의 폭과, 사이 + 홈의 폭의 합이다', () => {
    // H의 폭은 높이의 12/20
    expect(r3(textLong('HH H', 5, 1, 0.3309))).toBe(r3(9 + 0.5 + 3 * 1.3309));
    const ends = (align: -1 | 0 | 1): number[] => ((l) => [Math.min(...l.map((e) => Math.min(e.ax, e.bx))), Math.max(...l.map((e) => Math.max(e.ax, e.bx)))].map(r3))(built(jobOf(words({ align, spots: [{ x: 50, y: 10, text: 'HH' }] }))).cut.letter!.lines);
    expect([ends(-1), ends(0), ends(1)]).toEqual([[50, 57.331], [46.335, 53.665], [42.669, 50]]);
  });
  it('번호마다의 자리가 주석으로 적히고, 자리 사이는 안전 높이로 건너간다', () => {
    const plan = spotsFor({ text: '{n}', first: '9', x: 10, y: 10, nx: 2, ny: 1, px: 40, py: 0, by: 'x' })!;
    const { text, said } = built(jobOf(words({ spots: plan, nos: ['9', '10'] })));
    expect(said).toEqual(['9', '10']);
    const l = text.split('\r\n');
    expect(l.filter((t) => /PART|NUMBERS/.test(t))).toEqual(['(NUMBERS 9 TO 10 ARE FIXED - RUN ONCE)', '(PART 1 OF 2 - NO 9)', '(PART 2 OF 2 - NO 10)']);
    expect(l.slice(l.indexOf('(PART 2 OF 2 - NO 10)') + 1).slice(0, 3)).toEqual(['G0 Z30.', 'G0 X50. Y13.75', 'G0 Z2.']);
  });
});

describe('짓지 않는 까닭', () => {
  const at = (x: number, y: number, text = 'H'): Partial<LetterDraw> => ({ spots: [{ x, y, text }] });
  const drill = (x: number, y: number): CraftPart => ({ ...BLANK, kind: 'marks', floor: -5, tool: { call: '1', h: null, dia: 4, spin: 1000, feed: 100, plunge: 100 }, draw: { loops: [], islands: [], whole: true, tabs: null, stop: true, spots: [[x, y]] } });
  const pocket: CraftPart = { ...BLANK, kind: 'pocket', floor: -3, down: 2, side: 2, x: 50, y: 30, w: 40, l: 20, r: 3, tool: { call: '2', h: null, dia: 5, spin: 3000, feed: 400, plunge: 100 } };
  it('글과 공구', () => {
    expect(whys(words(at(10, 10, '  ')))).toEqual(['letter-none']);
    expect(whys(words(at(10, 10, 'A가')))).toEqual(['letter-odd 2']);
    expect(whys(words({}, {}, { cone: { point: 60, tip: 6 } }))).toEqual(['letter-cone 60 6 6']);
    expect(whys(words({ deep: 3 }, {}, { dia: 3 }))).toEqual(['letter-dia 3.564 3']);
    expect(whys(words({ high: 0.4 }))).toEqual(['letter-small 0.4 0.5']);
    // 부품이 터무니없이 많으면 놓아 보기 앞에 말한다
    expect(whys(words({ spots: spotsFor({ text: 'I', first: '', x: 0, y: 0, nx: 1000, ny: 1000, px: 1, py: 1, by: 'x' }, 400_000)! }))).toEqual(['many 400000']);
    // 높이 1.4에서는 0.23배인 0.322보다 가늘어야 한다
    expect(whys(words({ high: 1.4 }))).toEqual(['letter-fill 0.331 0.322']);
    expect(whys(words({ arc: { r: 5, out: false } }))).toEqual(['letter-arc 5 5']);
    expect(whys(words(), words({ deep: 0.01, spots: [{ x: 60, y: 10, text: 'B' }] }, {}, { cone: null, ball: true }))).toEqual(['shape-tool']);
  });
  it('붙는 글자, 소재의 밖, 바닥', () => {
    expect(whys(words({ gap: 0 })).map((t) => t.split(' ')[0])).toEqual(['letter-lap']);
    // 원의 안쪽에서는 머리가 모인다
    expect(whys(words({ align: 0, turn: 270, arc: { r: 8, out: false }, spots: [{ x: 50, y: 30, text: 'HHH' }], gap: 0.3 })).map((t) => t.split(' ')[0])).toEqual(['letter-lap']);
    // 앞의 글 위에 또 새김
    expect(whys(words(), words({ spots: [{ x: 12, y: 11, text: 'X' }] })).map((t) => t.split(' ')[0])).toEqual(['letter-lap']);
    // 홈의 반폭 0.165보다 가장자리에 가까움
    expect(whys(words(at(0.1, 10)))).toEqual(['letter-out 0.1 12.5']);
    expect(whys(words(at(0.2, 10)))).toEqual([]);
    expect(whys(words({ deep: 10 }, {}, { dia: 20, cone: { point: 1, tip: 0 } }))).toEqual(['letter-through -10 -10']);
  });
  it('구멍 위, 나중에 깎는 가공, 포켓의 바닥과 벽', () => {
    // H의 오른쪽 기둥은 X13, 구멍의 반지름 2 + 반폭 0.165
    expect(whys(drill(15.1, 12), words(at(10, 10)))[0]).toMatch(/^letter-over 13 \S+ -5 0$/);
    expect(whys(drill(15.2, 12), words(at(10, 10)))).toEqual([]);
    expect(whys(words(at(10, 10)), drill(15.1, 12))[0]).toMatch(/^letter-later 2 13 /);
    const face: CraftPart = { ...BLANK, kind: 'face', floor: -1, down: 1, side: 8, tool: { call: '3', h: null, dia: 10, spin: 1000, feed: 300, plunge: 100 } };
    expect(whys(words(), face)[0]).toMatch(/^letter-later 2 .* -1$/);
    // 윗면을 깎은 뒤면 그 면에서 잰다
    const faced = built(jobOf(face, words()));
    expect([faced.said, faced.cut.top, r3(faced.cut.low!)]).toEqual([['A-12'], -1, -1.2]);
    // 포켓(X30 ~ 70)의 바닥에서: 날은 3.2 위에서 반지름 0.05 + 3.2 × tan 30° = 1.898만큼 뻗는다
    const inside = built(jobOf(pocket, words(at(33, 28))));
    expect([inside.cut.top, inside.said, inside.cut.letter!.lifted, faced.cut.letter!.lifted]).toEqual([-3, ['H'], true, false]);
    expect(whys(pocket, words(at(31.7, 28))).map((t) => t.split(' ')[0])).toEqual(['letter-solid']);
    expect(whys(pocket, words(at(28, 28))).map((t) => t.split(' ')[0])).toEqual(['letter-over']);
  });
});

it('뒤집힌 물림: 자리는 앞에서 본 데이고 글자는 거울로 나오지 않는다. 번호는 그 부품을 따라간다', () => {
  const first = { ...jobOf(words()), origin: 'corner' as const };
  const ask = (axis: 'x' | 'y'): FlipAsk => ({ first, axis, zero: [-1, -1], on: 'stock', level: 'rest', thick: 10, safe: 40, hold: { 1: { way: 'none', grip: 0, under: 0 }, 2: { way: 'none', grip: 0, under: 0 } } });
  const back = words({ spots: [{ x: 20, y: 15, text: 'R1' }, { x: 60, y: 15, text: 'R2' }] });
  for (const axis of ['x', 'y'] as const) {
    const plan = planFlip(ask(axis));
    if (!plan.ok) throw new Error(JSON.stringify(plan.whys));
    const turned = turnJob(plan.plan, [back]);
    if (!turned.ok) throw new Error(JSON.stringify(turned.whys));
    const [one, two] = [built(first), built(turned.job)];
    expect(two.said).toEqual(['R1', 'R2']);
    // X 둘레로 넘기면 Y 15는 60 − 15 = 45로, Y 둘레면 X 20은 100 − 20 = 80으로. R의 기둥은 맞춤점에서 위로 선다
    const stem = two.cut.letter!.lines[0]!;
    expect([stem.ax, stem.ay, stem.bx, stem.by].map(r3)).toEqual(axis === 'x' ? [20, 45, 20, 50] : [80, 15, 80, 20]);
    const s = run(seeFlip(plan.plan, { job: first, cuts: one.cuts, grid: (one.seen as never as { grid: never }).grid }, [back], { job: turned.job, cuts: two.cuts, grid: (two.seen as never as { grid: never }).grid }));
    expect(s.ok && s.facts.meets).toEqual([]);
  }
});

it('깎기 탭의 공구: 새기는 공구는 적은 각의 V날로 읽고, 나사 밀은 이름으로 알아본다', () => {
  expect(toolKindFromText('D6 ENGRAVER TIP=60 FLAT=0.1')).toEqual({ kind: 'drill', angle: 60, tip: 0.1 });
  expect(toolKindFromText('D1 BALL END MILL')).toEqual({ kind: 'ball' });
  expect([{ name: 'THREAD MILL M36X4' }, { name: '나사 밀 M8' }, { name: 'D10 END MILL' }, { name: undefined }].map((t) => !!fileTool(t as never, { text: 'BEFORE THREAD MILLING' }).thread)).toEqual([true, true, false, true]);
});
