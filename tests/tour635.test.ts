/**
 * 635차: 빈 이동 줄이기(src/tour.ts · src/tour-path.ts) — 구멍을 도는 차례와 물러나는 높이만 고친 글. 답은 모두 손으로 적은 글이다.
 * 표에서 지은 무작위 프로그램을 따로 짠 해석기로 읽어 견준 것은 README 635차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { makeTour, pairKey, readTour, sameHoles, type TourAsk, type TourDoc, type TourPlan } from '../src/tour';
import { everyEnd, lengthOfOrder, shortOrder } from '../src/tour-path';

const run = <T>(g: Generator<unknown, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
type Kind = 'fanuc' | 'siemens' | 'heidenhain';
const read = (t: string, kind: Kind): TourDoc => parseForView(kind === 'heidenhain' ? 'a.h' : kind === 'siemens' ? 'a.mpf' : 'a.nc', new TextEncoder().encode(t), { ...(kind === 'heidenhain' ? {} : { dialect: kind }), lathe: false, steps: true } as never).nc as never;
const HEAD = '%\nO1\nG21 G90 G54\nT1 M6\nS1000 M3\nG0 X0. Y0.\nG43 Z50. H1\n';
const TAIL = 'G80\nG0 Z50.\nG0 X0. Y0.\nM30\n%\n';
/** 바뀐 줄만(번호는 1부터). 짓지 않았으면 까닭 */
const tour = (text: string, kind: Kind = 'fanuc', ask: Partial<TourAsk> = {}, dia = 5): string[] | string => {
  const was = read(text, kind);
  const plan = run(readTour(was, () => dia)) as TourPlan;
  const r = run(makeTour(was, new TextEncoder().encode(text), plan, { order: true, low: false, ends: false, off: new Set(), known: true, blocked: new Map(), ...ask }));
  if (!r.ok) return [...plan.groups.flatMap((g) => (g.why ? [g.why] : [])), ...plan.kept.keys()].join() || r.whys[0]!.text;
  const out = new TextDecoder().decode(r.made.bytes);
  const same = run(sameHoles(was, read(out, kind), r.made));
  if ('text' in same) return `${same.what} ${same.text}`;
  const [a, b] = [text.split('\n'), out.split('\n')];
  return b.flatMap((t, i) => (t === a[i] ? [] : [`${i + 1}: ${t}`]));
};

describe('구멍을 도는 차례', () => {
  it('첫 줄의 사이클 · Z · R · F · M8은 그 줄에 남고, 물려받던 X와 Y는 필요한 줄에만 적는다', () => {
    // 0에서 떠나 0으로 돌아온다: 10 → 90 → 20 → 80을 10 → 20 → 80 → 90(또는 거꾸로)으로
    expect(tour(`${HEAD}N8 G98 G81 X10. Y10. Z-10. R2. F100. M8\nN9 X90.\nN10 X20. Y15.\nN11 X80.\n${TAIL}`)).toEqual(['9: N9 X20. Y15.', '10: N10 X80. Y15.', '11: N11 X90. Y10.']);
    // Fanuc의 G74는 왼나사 탭이다(Sinumerik의 기준점 이동이 아니다)
    expect(tour(`${HEAD}G98 G74 X10. Y10. Z-10. R2. F100.\nX90.\nX20.\n${TAIL}`)).toEqual(['9: X20.', '10: X90.']);
    expect(tour(`${HEAD}G98G81X10.Y10.Z-10.R2.F100.\nX90.\nX20.Y15.\nX80.\n${TAIL}`)).toEqual(['9: X20.Y15.', '10: X80.Y15.', '11: X90.Y10.']);
  });

  it('뒤의 줄이 마지막 구멍의 자리에 기대면 마지막은 그대로 둔다', () => {
    const body = 'G98 G81 X90. Y10. Z-10. R2. F100.\nX20.\nX80.\nX50.\nG80\n';
    const last = (tail: string): string => (tour(`${HEAD}${body}${tail}M30\n%\n`) as string[]).at(-1)!;
    // 이어서 (200, 10)으로 가면 90이 마지막이어야 짧다
    expect(last('G0 X200. Y10.\n')).toBe('11: X90.');
    for (const tail of ['G0 X200.\n', 'G91 G0 X200.\nY10.\nG90\n', 'G1 Z-3. F50.\nG0 Z50.\nX200. Y10.\n', 'G12 I5. F50.\nG0 X200. Y10.\n']) expect(last(tail)).not.toMatch(/^11:/);
  });

  it('가운데서 Z가 바뀌면 거기까지가 한 묶음이다. 줄마다 Z와 R을 적으면 구멍과 함께 옮긴다. 증분은 앞의 구멍에서 다시 센다', () => {
    expect(tour(`${HEAD}G98 G81 X10. Y10. Z-10. R2. F100.\nX90.\nX20.\nX100. Z-15.\nX10. Y12.\nX95.\n${TAIL}`)).toEqual(['9: X20.', '10: X90.', '12: X95. Y12.', '13: X10.']);
    expect(tour(`${HEAD}G98 G81 X10. Y10. Z-10. R2. F100.\nX90. Z-11. R3.\nX20. Z-12. R4.\nX80. Z-13. R5.\n${TAIL}`)).toEqual(['9: X20. Z-12. R4.', '10: X80. Z-13. R5.', '11: X90. Z-11. R3.']);
    expect(tour(`${HEAD}G91 G98 G81 X10. Y10. Z-12. R-48. F100.\nX80.\nX-70. Y5.\nX60.\nG80\nG90 G0 Z50.\nG0 X0. Y0.\nM30\n%\n`)).toEqual(['9: X10. Y5.', '10: X60. Y0.', '11: X10. Y-5.']);
  });

  it('MCALL과 CYCLE을 줄마다 부르는 꼴, M99와 CYCL CALL에서도 자리만 바꾼다. 구멍의 이름을 적은 주석은 함께 간다', () => {
    const sie = 'G71 G90 G54\nT1 D1 M6\nS1000 M3 F100\nG0 X0 Y0 Z50\n';
    expect(tour(`${sie}MCALL CYCLE81(50,0,2,-10)\nX10 Y10 ; A\nX90 ; B\nX20 ; C\nMCALL\nG0 X200 Y0\nM30\n`, 'siemens')).toEqual(['7: X20 ; C', '8: X90 ; B']);
    expect(tour(`${sie}X10 Y10\nCYCLE81(50,0,2,-10)\nX90\nCYCLE81(50,0,2,-10)\nX20\nCYCLE81(50,0,2,-10)\nG0 X200 Y0\nM30\n`, 'siemens')).toEqual(['7: X20', '9: X90']);
    const hei = '0 BEGIN PGM A MM\n1 TOOL CALL 1 Z S1000 F200\n2 L Z+100 R0 FMAX M3\n3 CYCL DEF 200 DRILLING ~\n    Q200=2 ;A ~\n    Q201=-10 ;B ~\n    Q206=150 ;C ~\n    Q202=5 ;D ~\n    Q210=0 ;E ~\n    Q203=+0 ;F ~\n    Q204=50 ;G ~\n    Q211=0 ;H\n4 L X+0 Y+0 R0 FMAX\n';
    const end = '9 L X+200 Y+0 R0 FMAX\n10 M30\n11 END PGM A MM\n';
    expect(tour(`${hei}5 L X+10 Y+10 R0 FMAX M99\n6 L X+90 FMAX M99\n7 L X+20 FMAX M99\n${end}`, 'heidenhain')).toEqual(['15: 6 L X+20 FMAX M99', '16: 7 L X+90 FMAX M99']);
    expect(tour(`${hei}5 L X+10 Y+10 R0 FMAX\n6 CYCL CALL\n7 L X+90 R0 FMAX\n8 CYCL CALL\n7 L X+20 R0 FMAX\n8 CYCL CALL\n${end}`, 'heidenhain')).toEqual(['16: 7 L X+20 R0 FMAX', '18: 7 L X+90 R0 FMAX']);
  });

  it('차례가 뜻을 가지거나 한 줄이 여럿을 뚫거나 여러 번 도는 줄은 바꾸지 않고 까닭을 말한다', () => {
    const cyc = 'G98 G81 X10. Y10. Z-10. R2. F100.\n';
    expect(tour(`${HEAD}${cyc}X90.\nX12.\n${TAIL}`)).toBe('twice');
    expect(tour(`${HEAD}${cyc}X90. K2\n/X20.\n${TAIL}`)).toBe('many,skip');
    expect(tour(`${HEAD}G99 G81 X10. Y10. Z-10. R2. F100.\nX90. Z-10. R8.\nX20. Z-10. R2.\n${TAIL}`)).toBe('level');
    expect(tour(`${HEAD}G98 G81 Z-10. R2. F100. K0\nM98 P2\nG80\nM30\nO2\nX90. Y10.\nX10.\nX80.\nM99\n%\n`)).toBe('sub');
    // R점으로만 물러나는 묶음은 소재를 알아야 바꾼다
    const low = `${HEAD}G99 G81 X10. Y10. Z-10. R2. F100.\nX90.\nX20.\n${TAIL}`;
    expect([tour(low, 'fanuc', { known: false }), (tour(low) as string[]).length]).toEqual(['더 짧아지는 차례가 없습니다.', 2]);
  });
});

describe('물러나는 높이', () => {
  const body = `${HEAD}G98 G81 X10. Y10. Z-10. R2. F100.\nX20.\nX30.\nX40.\nG80\nG0 X200. Y10.\nM30\n%\n`;
  it('다음 구멍까지만 G99로 가고, 마지막은 G98로 나온다. 닿은 짝의 앞은 처음 높이로 되돌린다', () => {
    expect(tour(body, 'fanuc', { low: true })).toEqual(['8: G99 G81 X10. Y10. Z-10. R2. F100.', '11: G98 X40.']);
    expect(tour(body, 'fanuc', { low: true, blocked: new Map([[pairKey(1, 2), 'high']]) })).toEqual(['8: G99 G81 X10. Y10. Z-10. R2. F100.', '9: G98 X20.', '10: G99 X30.', '11: G98 X40.']);
    expect(tour(body, 'fanuc', { low: true, known: false })).toBe('더 짧아지는 차례가 없습니다.');
  });

  it('다음 구멍의 R이 더 높으면 낮추지 않는다', () => {
    expect(tour(`${HEAD}G98 G81 X10. Y10. Z-10. R2. F100.\nX20. R8.\nX30. R2.\nG80\nG0 X200. Y10.\nM30\n%\n`, 'fanuc', { low: true })).toEqual(['9: G99 X20. R8.', '10: G98 X30. R2.']);
  });
});

describe('다시 읽어 견주기와 짧은 차례', () => {
  it('망가뜨린 글을 잡는다', () => {
    const text = `${HEAD}G98 G81 X10. Y10. Z-10. R2. F100.\nX90.\nX20. Y15.\nX80.\n${TAIL}`;
    const was = read(text, 'fanuc');
    const plan = run(readTour(was, () => 5)) as TourPlan;
    const r = run(makeTour(was, new TextEncoder().encode(text), plan, { order: true, low: false, ends: false, off: new Set(), known: true, blocked: new Map() }));
    if (!r.ok) throw new Error(r.whys[0]!.text);
    const out = new TextDecoder().decode(r.made.bytes);
    const what = (from: string, to: string): string | null => {
      expect(out).toContain(from);
      const same = run(sameHoles(was, read(out.replace(from, to), 'fanuc'), r.made));
      return 'text' in same ? same.what : null;
    };
    expect(what('M30', 'M30')).toBeNull();
    expect([what('X80. Y15.', 'X80.5 Y15.'), what('Z-10.', 'Z-11.'), what('X90. Y10.', 'X90.'), what('G98 G81', 'G99 G81'), what('F100.', 'F120.'), what('Z50. H1', 'Z40. H1'), what('G80\n', 'G80 M5\n')]).toEqual(['구멍의 자리와 깊이', '구멍의 자리와 깊이', '구멍의 자리와 깊이', '뚫는 길', '뚫는 길', '글', '글']);
  });

  it('작은 묶음은 모든 차례를 대어 본 것과 같고, 큰 묶음은 처음보다 길지 않다. 지날 수 없는 짝은 지나지 않는다', () => {
    let z = 11;
    const rnd = (): number => (z = (Math.imul(z, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
    const make = (n: number, wall: readonly number[] = []) => {
      const p = Array.from({ length: n }, () => [rnd() * 100, rnd() * 100]);
      return { n, cost: (a: number, b: number) => (wall.includes(a) && wall.includes(b) ? 1e12 : Math.hypot(p[a]![0]! - p[b]![0]!, p[a]![1]! - p[b]![1]!)), from: (a: number) => Math.hypot(p[a]![0]!, p[a]![1]!), to: (a: number) => 100 - p[a]![0]! };
    };
    const s = make(6, [0, 3]);
    let best = Infinity;
    const walk = (l: number[]): void => {
      if (l.length === 6) best = Math.min(best, lengthOfOrder(s, l));
      else for (let q = 0; q < 6; q++) if (!l.includes(q)) walk([...l, q]);
    };
    walk([]);
    const e = run(everyEnd(s));
    const got = [0, 1, 2, 3, 4, 5].flatMap((a) => [0, 1, 2, 3, 4, 5].flatMap((b) => (a === b ? [] : [lengthOfOrder(s, e.pick(a, b))])));
    expect(got.reduce((x, y) => Math.min(x, y))).toBeCloseTo(best, 9);
    expect(run(shortOrder(s, [0, 1, 2, 3, 4, 5])).length).toBe(6);
    const big = make(60, [4, 5]);
    const first = Array.from({ length: 60 }, (_, k) => k);
    const order = run(shortOrder(big, first));
    expect([...order].sort((a, b) => a - b)).toEqual(first);
    // 고르게 흩어진 점 n개의 가장 짧은 길은 0.7124 · √(n · 넓이)쯤이다
    expect(lengthOfOrder(big, order)).toBeLessThan(0.7124 * Math.sqrt(60 * 1e4) * 1.35);
  });
});
