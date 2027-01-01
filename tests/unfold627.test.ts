/**
 * 627차: 프로그램 펼치기(src/unfold.ts)와 나누기(src/divide.ts), 해석기가 적는 돈 차례(src/steps.ts), Heidenhain 주석의 공구, zip. 답은 모두 손으로 적었다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import type { NcOpenOptions, NcPayload } from '../src/app/protocol';
import { makeDivided, samePart, type DivideAsk } from '../src/divide';
import { chained, makeFlat, makeFrames, sameUnfolded, type UnfoldAsk } from '../src/unfold';
import { crc32, zipOf } from '../src/zip';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const enc = (t: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(t);
const dec = new TextDecoder();
const read = (b: Uint8Array, o: NcOpenOptions = {}, name = 'a.nc'): NcPayload => parseForView(name, b.slice(), { dialect: 'fanuc', lathe: false, steps: true, ...o }).nc!;
const ALL: UnfoldAsk = { subs: true, macros: true, cycles: true, arcs: 0, frames: false };
/** 펼친 글, 짓지 않으면 까닭. 다시 읽어 견준 것이 다르면 던진다 */
function unfold(text: string, more: Partial<UnfoldAsk> = {}, o: NcOpenOptions = {}): string {
  const ask = { ...ALL, ...more };
  const first = read(enc(text), o);
  let made = null as ReturnType<typeof chained> | null;
  let [bytes, now] = [enc(text), first];
  if (ask.subs || ask.macros || ask.cycles || ask.arcs) {
    const r = run(makeFlat(first as never, bytes, ask));
    if (!r.ok) return r.whys[0]!.text;
    made = r.made;
    [bytes, now] = [r.made.bytes, read(r.made.bytes, o)];
  }
  if (ask.frames) {
    const r = run(makeFrames(now as never, bytes));
    if (!r.ok) return r.whys[0]!.text;
    made = made ? chained(made, r.made) : r.made;
    now = read(made.bytes, o);
  }
  const said = run(sameUnfolded(first as never, now as never, made!, ask));
  if ('text' in said) throw new Error(`${said.what} ${said.line + 1}`);
  return dec.decode(made!.bytes);
}
const HEAD = 'G21 G90 G54\nT1 M6\nG43 H1 Z50. M3 S1000\n';
const FLAT = { subs: false, macros: false, cycles: false };

describe('프로그램 펼치기', () => {
  it('되풀이 · 갈래 · 매크로를 돈 차례대로 적고, 값은 기계의 자리로 반올림한다', () => {
    expect(unfold(`${HEAD}#1=0 (DEPTH)\nG0 X0 Y0\nWHILE[#1 LT 3]DO1\n#1=#1+1\nIF[#1 EQ 2]GOTO10\nG1 X[#1/3] F100\nN10 G1 Y#1\nEND1\nG65 P9010 A7.\nM98 P20020\nM30\nO9010\nG1 X#1 Y#2 F80\nM99\nO0020\nG91 G0 Z5. M8\nG90 M99\n%\n`)).toBe(
      `${HEAD}(DEPTH)\nG0 X0 Y0\nG1 X0.333 F100\nN10 G1 Y1.\nG1 Y2.\nG1 X1. F100\nG1 Y3.\n(G65 O9010)\nG1 X7. F80\n(M98 O20020)\nG91 G0 Z5. M8\nG90\nG91 G0 Z5. M8\nG90\nM30\n%\n`,
    );
  });
  it('고정 사이클은 구멍마다 풀고 F · 돌아오는 높이 · 머무름 · 뒤의 이동 방식을 지킨다. 탭은 그대로 둔다', () => {
    expect(unfold(`${HEAD}G0 X0 Y0 Z20.\nG1 X1. F50\nG99 G82 X10. Z-5. R2. P500 F80\nG98 X20.\nG80\nX30.\nG84 X40. Z-5. R2. F100\nG80\nM30\n`)).toBe(
      `${HEAD}G0 X0 Y0 Z20.\nG1 X1. F50\nF80\nG0 X10. Y0.\nZ2.\nG1 Z-5.\nG4 P500\nG0 Z2.\nG0 X20. Y0.\nZ2.\nG1 Z-5.\nG4 P500\nG0 Z20.\nG80\nG1 X30.\nG84 X40. Z-5. R2. F100\nG80\nM30\n`,
    );
  });
  it('655차: 다시 읽는 확인은 틀(거울 · 회전 · 배율 · 옮기기)의 가운데와 축이 조금만 달라도 잡는다. 값에 뜻이 없는 것(Haas G101의 수)은 같은 글이다', () => {
    const differs = (on: string, off: string, to: string, dialect: NcOpenOptions['dialect'] = 'fanuc'): boolean => {
      const text = (t: string): string => `${HEAD}G0 X10. Y5. Z5.\nG1 Z-1. F100.\n${t}\nG1 X30. Y12.\nG2 X40. Y22. I10. J0.\nG1 X12. Y-7. Z-2.\n${off}\nG0 Z50.\nM30\n`;
      const [a, b] = [on, to].map((t) => read(enc(text(t)), { dialect }));
      return 'text' in run(sameUnfolded(a as never, b as never, { source: Int32Array.from({ length: 20 }, (_, k) => k), slack: null, digits: 3, loose: 0 }, ALL));
    };
    expect([
      ...['G51.1 X0.', 'G51.1 X0.005', 'G51.1 Y0.'].map((t) => differs('G51.1 X0.', 'G50.1 X0.', t)),
      ...['G101 X1.', 'G101 Y0.', 'G101'].map((t) => differs('G101 X0.', 'G100 X0.', t, 'haas')),
      ...['G68 X1. Y2.01 R30.', 'G68 X1. Y2. R30.01', 'G68 X1. Y2. R390.'].map((t) => differs('G68 X1. Y2. R30.', 'G69', t)),
      ...['G51 X1.01 Y2. Z0. P2.', 'G51 X1. Y2. Z0.01 P2.', 'G51 X1. Y2. Z0. P2.001'].map((t) => differs('G51 X1. Y2. Z0. P2.', 'G50', t)),
      differs('G52 X3. Y4. Z1.', 'G52 X0. Y0. Z0.', 'G52 X3. Y4. Z1.005'),
    ]).toEqual([false, true, true, false, true, true, true, true, false, true, true, true, true]);
  });
  it('644차: Mach로 푼 휴지에는 소수점을 적는다(없으면 Mach4가 1/1000초로 읽는다). LinuxCNC는 전과 같다', () => {
    const [text, flat] = ['G21 G90\n#1=2\nG4 P#1\nG0 X0 Y0 Z20\nG82 X10 Z-5 R2 P1. F80\nG80\nM30\n', (p: string, q: string): string => `G21 G90\nG4 P${p}\nG0 X0 Y0 Z20\nF80\nG0 X10. Y0.\nZ2.\nG1 Z-5.\nG4 P${q}\nG0 Z20.\nG80\nM30\n`];
    expect([unfold(text, {}, { dialect: 'mach3' }), unfold(text, {}, { dialect: 'linuxcnc' })]).toEqual([flat('2.', '1.'), flat('2', '1')]);
  });
  it('원호는 허용 폭 안의 선분으로, G68 · 거울 · G52는 그 틀을 거친 좌표로 적는다', () => {
    expect(unfold(`${HEAD}G0 X10. Y0 Z0\nG3 X10. Y0 Z-4. I-10. J0 F100\nM30\n`, { arcs: 5 })).toBe(`${HEAD}G0 X10. Y0 Z0\nF100\nG1 X0. Y10. Z-1.\nX-10. Y0. Z-2.\nX0. Y-10. Z-3.\nX10. Y0. Z-4.\nM30\n`);
    expect(unfold(`${HEAD}G68 X10. Y0 R90.\nG0 X20. Y0\nG1 Z-1. F100\nG69\nG51.1 X0\nG90 G0 X10. Y0\nG41 D1 G1 X20.\nG3 X30. Y10. I0 J10.\nG40 G1 X40.\nG50.1 X0\nG52 X5. Y0\nG0 X0 Y0\nM30\n`, { ...FLAT, frames: true })).toBe(
      `${HEAD}G0 X10. Y10.\nG1 Z-1. F100\nG90 G0 X-10. Y0\nG42 D1 G1 X-20.\nG2 X-30. Y10. I0 J10.\nG40 G1 X-40.\nG0 X5. Y0\nM30\n`,
    );
  });
  it('모르는 값과 다르게 적어야 하는 줄은 까닭을 말하고 짓지 않는다', () => {
    expect([
      unfold(`${HEAD}G0 X#500\nM30\n`),
      unfold(`${HEAD}#1=#5021\nM30\n`),
      unfold(`${HEAD}G0 X0\nM98 P77\nM30\n`),
      unfold(`${HEAD}#1=2.\nG0 X#1\nM98 P20\nM30\nO20\nG1 Y1. F100\nM99\n`, { macros: false }),
      unfold(`${HEAD}G0 X0 Y0 Z5.\nG81 Z-5. R2. F80 L0\nM98 P20\nG80\nG82 Z-6. R2. P100 F80 L0\nM98 P20\nG80\nM30\nO20\nX10.\nM99\n`, { subs: false, macros: false }),
      unfold(`${HEAD}N1 G4 P1\nGOTO1\n`),
      unfold('G21\nT0101\nM30\n', {}, { lathe: true, dialect: 'mach3' }),
    ]).toEqual([
      '값을 넣지 않은 변수 #500을(를) 읽습니다. 기계에서 넣는 값이면 앱이 알 수 없습니다.',
      '기계의 상태를 읽거나 바꾸는 변수 #5021을(를) 씁니다. 돌릴 때마다 달라질 수 있어 펼치지 않습니다.',
      '부프로그램 O77을(를) 이 파일에서 찾지 못했습니다. 다른 파일이면 함께 여십시오.',
      '이 줄은 변수를 씁니다. 「변수와 셈과 갈래」도 함께 고르십시오.',
      '부를 때마다 다르게 적어야 하는 줄입니다. 「부프로그램 부르기」도 함께 고르십시오.',
      '끝나지 않는 되풀이라 어디까지 펼칠지 정할 수 없습니다.',
      '이 컨트롤러의 선반 사이클은 펼치지 않습니다. Fanuc · Haas · LinuxCNC · Sinumerik만 됩니다.',
    ]);
  });
  it('망가뜨린 글은 다시 읽어 견줄 때 걸린다', () => {
    const text = `${HEAD}G0 X0 Y0\nM98 P20 L2\nM30\nO20\nG91 G1 X5. F100\nM8\nG4 P300\nG90 G0 Z20.\nM99\n`;
    const first = read(enc(text));
    const r = run(makeFlat(first as never, enc(text), ALL));
    if (!r.ok) throw new Error(r.whys[0]!.text);
    const good = dec.decode(r.made.bytes);
    const what = (from: string, to: string): string => {
      expect(good).toContain(from);
      const said = run(sameUnfolded(first as never, read(enc(good.replace(from, to))) as never, r.made, ALL));
      return 'text' in said ? said.what : '같음';
    };
    expect([what('X5.', 'X5.'), what('X5.', 'X6.'), what('F100', 'F90'), what('M8\n', '\n'), what('P300', 'P30'), what('G90 G0 Z20.', 'G90 G1 Z20.'), what('G0 X0', 'G1 X0'), what('S1000', 'S900')]).toEqual(['같음', '끝점', '이송', '상태', '걸리는 시간', '이동 종류', '이동 종류', '주축']);
  });
  it('변수로 적은 P도 Fanuc에서는 밀리초다', () => {
    const time = (p: string): number => read(enc(`${HEAD}#1=500\nG0 X0 Y0\nG1 X10. F600\nG4 P${p}\nM30\n`)).timeline.at(-1)!;
    expect(time('#1')).toBeCloseTo(time('500'), 9);
  });
});

describe('프로그램 나누기', () => {
  const cut = (text: string, ask: DivideAsk, o: NcOpenOptions = {}, name = 'a.nc'): string | string[] => {
    const nc = read(enc(text), { steps: false, ...o }, name);
    const r = run(makeDivided(nc as never, enc(text), ask));
    if (!r.ok) return [...r.whys.map((w) => `${w.line + 1} ${w.text}`), ...r.asks.map((x) => x.code)].join(' / ');
    return r.made.parts.map((x) => {
      expect(samePart(nc as never, read(x.bytes, { steps: false, ...o }, name) as never, x)).toBeNull();
      return dec.decode(x.bytes);
    });
  };
  const MILL = `%\nO0100 (PLATE)\n${HEAD}G0 X0 Y0\nZ2. M8\nG1 Z-1. F100\nX50.\nG0 Z50. M9\nM98 P200\nT2 M6\nS2000 M3\nG0 X10. Y10.\nG43 H2 Z50.\nG1 Z-5. F80\nG0 Z50.\nM30\nO0200\nG0 X5. Y5.\nG1 Z-2. F50\nG0 Z50.\nM99\n%\n`;
  it('공구마다: 토막마다 상태를 되살리고 공구를 올려 끝내며, 부르는 부프로그램과 새 번호를 넣는다', () => {
    const [a, b] = cut(MILL, { by: 'tool', most: 0 }) as string[];
    expect(a).toBe(MILL.replace(/T2 M6[^]*?M30/, 'G91 G28 Z0.\nG90\nM9\nM5\nM30'));
    expect(b!.split('\n').slice(0, 3)).toEqual(['%', 'O0101 (PLATE)', '(PART 2 OF 2, FROM LINE 12)']);
    expect(b!.split('(ORIGINAL PROGRAM)\n')[1]).toBe('T2 M6\nS2000 M3\nG0 X10. Y10.\nG43 H2 Z50.\nG1 Z-5. F80\nG0 Z50.\nM30\n%\n');
  });
  it('줄 수로: 재료 속에서는 자르지 않고, 자를 자리가 없으면 어디인지 말한다', () => {
    const slot = (n: number): string => `G0 X0 Y${n}.\nZ2.\nG1 Z-1. F100\nX50.\nG0 Z50.\n`;
    const text = `${HEAD}${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => slot(n * 10)).join('')}M30\n`;
    const parts = cut(text, { by: 'lines', most: 34 }) as string[];
    expect(parts.map((x) => x.trimEnd().split('\n').length <= 34)).toEqual([true, true]);
    expect(parts.map((x) => [...x.replace(/^[^]*ORIGINAL PROGRAM\)\n/, '').matchAll(/Y(\d+)\.$/gm)].map((m) => m[1]).join(' '))).toEqual(['10 20 30 40 50', '60 70 80']);
    expect(cut(text, { by: 'lines', most: 21 })).toMatch(/안전하게 자를 자리가 없어 한도를 넘습니다/);
    expect(cut(text.replace('S1000\n', 'S1000\nM77\n'), { by: 'lines', most: 34 })).toBe('M77');
  });
  it('Heidenhain은 처음에 적힌 이름을 토막마다 나누고 블록 번호를 잇는다', () => {
    const text = '0 BEGIN PGM A MM\n1 TOOL CALL 1 Z S1000\n2 L X+0 Y+0 R0 FMAX M3\n3 L Z+2 R0 FMAX\n4 L Z-1 F100\n5 L X+50\n6 L Z-1 R0 FMAX M91\n7 TOOL CALL 2 Z S2000\n8 L X+10 Y+10 R0 FMAX M3\n9 L Z+2 R0 FMAX\n10 L Z-5 F80\n11 L Z-1 R0 FMAX M91\n12 M30\n13 END PGM A MM\n';
    const [a, b] = cut(text, { by: 'tool', most: 0 }, { dialect: undefined }, 'a.h') as string[];
    expect(a!.split('\n').slice(6)).toEqual(['6 L Z-1 R0 FMAX M91', '7 L Z-1 R0 FMAX M91', '8 M9', '9 M5', '12 M30', '13 END PGM A MM', '']);
    expect([b!.split('\n')[0], b!.trimEnd().split('\n').at(-1)]).toEqual(['0 BEGIN PGM A_2 MM', '13 END PGM A_2 MM']);
  });
  it('다음 공구의 첫 이동이 우연히 앞 공구가 있던 높이로 가도 토막의 짝을 짓는다', () => {
    const text = 'G21G90G54\nT1M6\nS1000M3\nG0X0.Y0\nG0Z20\nG1Z5F500\nG0Z60.\nT9M6\nS2800M3\nG0X-22.6Y-23.4Z20.\nG0Z60\nT2M6\nS1400M4\nG0X14.7Y1.9Z20.\nG0Z50M9\nM5\nM30\n';
    expect(cut(text, { by: 'tool', most: 0 }, { dialect: 'grbl' }).length).toBe(3);
  });
  it('zip은 파일마다의 이름과 검사 값을 담는다', () => {
    const z = zipOf([{ name: '가.nc', bytes: enc('123456789') }], new Date(2026, 11, 26, 10, 20, 30));
    const v = new DataView(z.buffer);
    expect([crc32(enc('123456789')).toString(16), v.getUint32(0, true), v.getUint32(14, true).toString(16), dec.decode(z.subarray(30, 36)), dec.decode(z.subarray(36, 45)), v.getUint32(z.length - 22, true), v.getUint32(z.length - 6, true)]).toEqual(['cbf43926', 0x04034b50, 'cbf43926', '가.nc', '123456789', 0x06054b50, 45]);
  });
});

describe('Heidenhain 주석의 공구', () => {
  const tools = (...l: string[]): unknown[] => read(enc(['0 BEGIN PGM A MM', ...l, 'L X+0 Y+0 Z+5 R0 FMAX', 'L Z-1 F100', '99 END PGM A MM'].join('\n')), { dialect: undefined, steps: false }, 'a.h').tools.map((t) => [t.number, t.name, t.diameter]);
  it('부르는 줄 끝과 번호를 적은 목록에서 이름과 지름을 읽고, 적은 반지름이 먼저다', () => {
    expect([
      tools('TOOL CALL 5 Z S900 ; DRILL D6.8'),
      tools('; T5 D7 DRILL', 'TOOL DEF 5 L+0 R+3.4', 'TOOL CALL 5 Z S900'),
      tools('TOOL CALL "BOHRER_7" Z S900 ; D6.8'),
      // 공구를 말하지 않는 주석: 다른 공구의 것, 앞줄에 적은 모양의 이름, 회전수만 바꾼 줄의 것
      tools('; POCKET D20', 'TOOL CALL 5 Z S900 ; T6 D=10 - END MILL', 'TOOL CALL Z S1200 ; D8 FINISH'),
    ]).toEqual([[[5, 'DRILL D6.8', 6.8]], [[5, 'D7 DRILL', 6.8]], [[100000, 'BOHRER_7', 6.8]], [[5, undefined, undefined]]]);
  });
});
