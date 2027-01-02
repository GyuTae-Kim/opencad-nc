/**
 * 625차: 서로 다른 프로그램을 한 파일로 합치기(src/join.ts). 합친 글은 손으로 적은 답이고, 지은 파일을 다시 읽어 부품마다의 이동이 처음 프로그램과 같은지까지 본다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import type { NcPayload } from '../src/app/protocol';
import { boxOf, crossings, joinNotice, makeJoined, orderOf, rerunWhy, seatedMoves, type JoinAsk, type Joined } from '../src/join';
import { samePlaced } from '../src/place';

const bytes = (t: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(t);
const read = (t: string, dialect: string, again = false): NcPayload => parseForView('a.nc', bytes(t), { dialect, again } as never).nc!;
const end = <T>(g: Generator<void, T>): T => {
  let s = g.next();
  while (!s.done) s = g.next();
  return s.value;
};
interface Made extends Joined {
  text: string;
  docs: NcPayload[];
  now: NcPayload;
}
type Ask = { order?: JoinAsk['order']; wcs?: (string | null)[]; same?: [string, string][]; dialect?: string; at?: ([number, number] | null)[] } & Pick<JoinAsk, 'twin' | 'over'>;
/** 합친 것. 짓지 않았으면 「프로그램:줄 까닭」 */
function join(texts: string[], { order = 'tool', wcs = ['G54', 'G55', 'G56'], same = [], dialect = 'fanuc', at = [], twin, over }: Ask = {}): Made | string {
  const docs = texts.map((t) => read(t, dialect));
  const r = end(makeJoined(docs.map((doc, k) => ({ doc, bytes: bytes(texts[k]!), box: at[k] ? boxOf(doc, () => 5, at[k]!) : null })), { order, wcs, same: new Map(same), twin, over }));
  if (!r.ok) return `${r.whys[0]!.part + 1}:${r.whys[0]!.line + 1} ${r.whys[0]!.text}`;
  const text = new TextDecoder().decode(r.made.bytes);
  return { ...r.made, text, docs, now: read(text, dialect, true) };
}
function made(texts: string[], ask: Ask = {}): Made {
  const r = join(texts, ask);
  if (typeof r === 'string') throw new Error(r);
  expect(samePlaced(r.docs[0]!, r.now, r, joinNotice)).toHaveProperty('moves');
  // 630차: 되풀이해 돌려도 첫 부품이 처음과 같다
  expect(rerunWhy(r.now, r)).toBeNull();
  return r;
}

const PLATE = '%\nO1 (PLATE)\nG21 G17 G90 G40 G49 G80\nT1 M6\nG0 G54 X0 Y0 S900 M3\nG43 H1 Z50.\nZ2.\nG1 Z-2. F300\nG41 D1 X10.\nX30.\nG40 X40.\nG0 Z50.\nM5\nT2 M6\nG0 G54 X5. Y5. S2000 M3\nG43 H2 Z50.\nG99 G81 Z-8. R2. F100\nX15.\nG80\nG0 Z50.\nG91 G28 Z0.\nG90\nM30\n%\n';
const COVER = '%\nO2 (COVER)\nG21\nT2 M6\nG0 X0 Y0 S1500 M3\nG43 H2 Z50.\nZ2.\nG1 Z-1. F250\nG42 D2 X12.\nX25.\nG40 X35.\nG0 Z50.\nM98 P100\nT1 M6\nG0 X9. Y9. S700 M3\nG43 H1 Z50.\nG81 Z-4. R1. F90\nG80\nG0 Z50.\nM30\nO100\nG91 X3. Y3.\nG90\nM99\n%\n';

describe('한 파일로 합치기', () => {
  it('같은 공구를 모으고, 부딪친 번호를 H · D와 함께 옮기고, 이음마다 상태를 다시 적는다', () => {
    // COVER의 T2 = PLATE의 T1, COVER의 T1 = PLATE의 T2. D는 따로 두므로 같은 공구의 D2는 빈 번호로 간다
    const r = made([PLATE, COVER], { same: [['1:2', '0:1'], ['1:1', '0:2']] });
    expect(r.text.split('\n')).toEqual([
      '%', 'O1 (PLATE)', 'G21 G17 G90 G40 G49 G80', 'T1 M6', 'G0 G54 X0 Y0 S900 M3', 'G43 H1 Z50.', 'Z2.', 'G1 Z-2. F300', 'G41 D1 X10.', 'X30.', 'G40 X40.', 'G0 Z50.', 'M5',
      '(PROGRAM 2 T1)', 'G91 G28 Z0.', 'G90 G17 G21 G40 G49 G80', 'G94 G98', 'G55',
      '(COVER)', 'G21', 'G0 X0 Y0 S1500 M3', 'G43 H1 Z50.', 'Z2.', 'G1 Z-1. F250', 'G42 D3 X12.', 'X25.', 'G40 X35.', 'G0 Z50.', 'M98 P100',
      'T2 M6', 'G0 X9. Y9. S700 M3', 'G43 H2 Z50.', 'G81 Z-4. R1. F90', 'G80', 'G0 Z50.',
      '(PROGRAM 1 T2)', 'G91 G28 Z0.', 'G90 G17 G21 G40 G49 G80', 'G94 G98', 'G54',
      'G0 G54 X5. Y5. S2000 M3', 'G43 H2 Z50.', 'G99 G81 Z-8. R2. F100', 'X15.', 'G80', 'G0 Z50.', 'G91 G28 Z0.', 'G90',
      'M30', 'O100', 'G91 X3. Y3.', 'G90', 'M99', '%', '',
    ]);
    expect(r.swaps).toEqual([4, 2]);
    expect(r.notes.map((n) => n.text.slice(0, 32))).toEqual(['같은 공구로 골랐어도 D는 따로 둡니다(T1 D1 D3).']);
  });

  it('644차: 같은 프로그램을 여러 자리에 놓으면 번호를 모두 함께 쓰고, 정한 높이로 건너간다. 길이 보정은 끄지 않고, 물리고 멈추는 줄은 뺀다', () => {
    const one = '%\nO1\nG91 G28 Z0.\nG21 G17 G90 G40 G49 G80\nT1 M6\nG0 G90 G49\nG0 G54 X0 Y0 S900 M3\nG43 H1 Z50. M8\nG1 Z-2. F300\nG41 D1 X10.\nG40 X20.\nG0 Z3.\nM9\nM5\nG91 G28 Z0. (HOME)\nM1\nM30\n%\n';
    const r = made([one, one, one], { twin: [null, 0, 0], over: { z: 30, rise: [0, 0, 12.5] } });
    const again = (n: number, z: string, wcs: string): string[] => ['(HOME)', `(PROGRAM ${n} T1)`, 'M9', `G90 G0 Z${z}`, 'G90 G0 G17 G21 G40', 'G94', wcs, 'G21 G17 G90 G40 G80', `G0 ${wcs} X0 Y0 S900 M3`, 'G43 H1 Z50. M8', 'G1 Z-2. F300', 'G41 D1 X10.', 'G40 X20.', 'G0 Z3.'];
    expect(r.text.split('\n').slice(13)).toEqual([...again(2, '30.', 'G55'), ...again(3, '30.', 'G56'), 'M9', 'M5', 'G91 G28 Z0. (HOME)', 'M1', 'M30', '%', '']);
    expect([r.swaps, r.low, r.maps.map((m) => m.d.get(1))]).toEqual([[3, 1], { done: 2, stops: 2, high: [] }, [1, 1, 1]]);
    // 높은 자리를 떠날 때는 그 좌표계에서 그만큼 낮은 값이다
    expect(made([one, one, one], { twin: [null, 0, 0], over: { z: 30, rise: [0, 12.5, 0] } }).text.match(/G90 G0 Z.*/g)).toEqual(['G90 G0 Z30.', 'G90 G0 Z17.5']);
    // 높이를 정하지 않으면 전처럼 기계 끝까지
    expect(made([one, one], { twin: [null, 0] }).text).toContain('(PROGRAM 2 T1)\nG90 G17 G21 G40 G49 G80\nG94\nG55\n');
  });

  it('644차: 자리를 건너가는 길은 테이블에서 잰 것이다 — 끝난 X · Y가 다음 부품의 처음과 같아 해석기가 만들지 않은 이동도, 원점의 높이도', () => {
    const one = '%\nO1\nG21 G90\nT1 M6\nG0 G54 X0 Y0 S900 M3\nG43 H1 Z20.\nG1 Z-2. F300\nX20.\nX0.\nG0 Z20.\nG91 G28 Z0.\nM30\n%\n';
    const at: [number, number, number][] = [[0, 0, 30], [100, 0, 0], [200, 0, 30]];
    // 높이 40에서 건너간다. 처음 자리의 좌표로 40이면 30 높은 자리의 좌표로는 10이다
    const r = made([one, one, one], { twin: [null, 0, 0], over: { z: 40, rise: at.map((v) => v[2]) } });
    expect(r.text.match(/G90 G0 Z.*/g)).toEqual(['G90 G0 Z20.', 'G90 G0 Z40.']);
    const boxes = at.map((v) => ({ min: [v[0] - 5, -5] as const, max: [v[0] + 25, 5] as const, top: v[2] }));
    expect(end(crossings(r.now, r, boxes, at, () => 5))).toEqual([]);
    const { points, count, more } = seatedMoves(r.now, r, at);
    // 옆으로 100씩 둘과, 둘째 자리에서 Z20(테이블에서 50 → 20, 해석기에는 이동이 없음). 셋째 자리의 Z20은 테이블에서 40 → 50이라 해석기의 20보다 10 짧다
    expect([count - r.now.moves.count, more]).toEqual([3, 100 + 30 + 100 - 10]);
    const low = Array.from({ length: count }, (_, i) => i).filter((i) => Math.abs(points[i * 3 + 3]! - points[i * 3]!) > 50).map((i) => [points[i * 3 + 2], points[i * 3 + 5]]);
    expect(low).toEqual([[50, 50], [40, 40]]);
    // 가운데 자리에 윗면이 45인 것이 있으면 첫 건너감은 50이라 지나고, 둘째는 40이라 걸린다
    expect(end(crossings(r.now, r, [boxes[0]!, { ...boxes[1]!, min: [150, -5], max: [170, 5], top: 45 }, boxes[2]!], at, () => 5)).map((c) => [c.part, c.over])).toEqual([[2, 1]]);
  });

  it('644차: 정한 높이로 건너갈 수 없는 이음은 기계 끝까지 물리고 까닭을 말한다', () => {
    const part = (first: string, last = 'G0 Z50.\nG91 G28 Z0.'): string => `%\nO1\nG21 G90\nT1 M6\n${first}\nG1 Z-2. F300\nX20.\n${last}\nM30\n%\n`;
    const OK = 'G0 G54 X0 Y0 S900 M3\nG43 H1 Z50.';
    const why = (b: string, a = part(OK)): string[] => {
      const r = made([a, b], { same: [['1:1', '0:1']], over: { z: 30, rise: [0, 0] } });
      expect(r.low!.done + r.low!.high.length).toBe(1);
      expect(/G28 Z0\.\n(?:.*\n)?\(PROGRAM 2/.test(r.text) || /\(PROGRAM 2 T1\)\nG91 G28 Z0\./.test(r.text)).toBe(!r.low!.done);
      return r.low!.high.map((x) => `${x.line + 1} ${x.text.slice(0, 11)}`);
    };
    const [ENTRY, LENGTH, LEAVE] = ['공구를 부른 뒤 Z를', '앞에서 켠 길이 보정', '앞 프로그램이 이 높이'].map((x) => x.slice(0, 11));
    expect(why(part(OK))).toEqual([]);
    // X와 Y를 두 줄에 나눠 적어도 Z 앞이면 된다
    expect(why(part('G0 G54 X0\nY0 S900 M3\nG43 H1 Z50.'))).toEqual([]);
    expect(why(part('S900 M3\nG0 G54 X0 Y0 G43 H1 Z50.'))).toEqual([`6 ${ENTRY}`]);
    // Z 앞에서 길이 보정을 끔, 길이 보정을 켜지 않음
    expect(why(part('G0 G54 X0 Y0 S900 M3\nG49\nG43 H1 Z50.'))).toEqual([`6 ${LENGTH}`]);
    expect(why(part('G0 G54 X0 Y0 S900 M3\nZ50.'))).toEqual([`6 ${LENGTH}`]);
    // 앞 프로그램이 G53으로 옮긴 자리에서 끝남
    expect(why(part(OK), part(OK, 'G0 Z50.\nG91 G28 Z0.\nG90 G53 G0 X-100.'))).toEqual([`4 ${LEAVE}`]);
  });

  it('644차: 앞 공구가 멈춘 X를 다시 적은 줄이 다른 부품 뒤에서 이동이 되어도 합친다. X와 Y를 두 줄에 적었으면 꺾어 간다', () => {
    const one = '%\nO1\nG21 G90\nT1 M6\nG0 G54 X0 Y5. S900 M3\nG43 H1 Z50.\nG1 Z-2. F300\nX30.\nG0 Z50.\nT2 M6\nG0 X30. S900 M3\nY43.\nG43 H2 Z50.\nG1 Z-2. F300\nG0 Z50.\nX10. Y20.\nM30\n%\n';
    const r = made([one, one], { twin: [null, 0], over: { z: 60, rise: [0, 0] } });
    expect([r.swaps, r.low!.done]).toEqual([[4, 2], 2]);
    const s = seatedMoves(r.now, r, [[0, 0, 0], [100, 0, 0]]);
    const far = Array.from({ length: s.count }, (_, i) => i).filter((i) => Math.abs(s.points[i * 3 + 3]! - s.points[i * 3]!) > 60).map((i) => Array.from(s.points.subarray(i * 3, i * 3 + 6)));
    expect(far.at(-1)).toEqual([110, 20, 60, 30, 20, 60]);
  });

  it('644차: X와 Y를 두 줄에 적은 프로그램이 앞 부품과 같은 Y에서 끝나도 합친다', () => {
    const two = (y: number): string => `%\nO1\nG21 G90\nT1 M6\nG0 G54 X0\nY5. S900 M3\nG43 H1 Z50.\nG1 Z-2. F300\nG0 Z50.\nG91 G28 Z0.\nG90\nT2 M6\nG0 X30.\nY${y}. S900 M3\nG43 H2 Z50.\nG1 Z-2. F300\nG0 Z50.\nG91 G28 Z0.\nG90\nM30\n%\n`;
    expect(made([two(5), two(5)], { twin: [null, 0] }).swaps).toEqual([4, 2]);
  });

  it('같은 공구라고 고르지 않으면 합치지 않고 빈 번호로 옮긴다. 부프로그램과 되풀이 앞자리, 좌표계, 미리 부르는 T도 따라간다', () => {
    const a = 'G21 G90\nT1 M6 (T1 D10. A)\nT2\nG0 G54 X0 Y0 S900 M3\nG43 H1 Z50.\nM98 P20100\nG0 Z50.\nM6\nT1\nG0 X5. Y5. S800 M3\nG43 H2 Z50.\nG1 Z-1. F50\nG0 Z50.\nM30\nO100\nG91 G1 Z-1. F80\nX4.\nG90 G0 Z50.\nM99\n';
    const r = made([a, a.replace('X4.', 'X6.')], { order: 'part' });
    // 뒤 프로그램의 T1 T2는 T3 T4로, O100은 빈 O1001로
    expect(r.text.split('\n').slice(13)).toEqual([
      '(PROGRAM 2 T3)', 'G91 G28 Z0.', 'G90 G17 G21 G40 G49 G80', 'G94', 'G55', 'G21 G90', 'T3 M6 (T3 D10. A)', 'T4', 'G0 G55 X0 Y0 S900 M3', 'G43 H3 Z50.', 'M98 P21001', 'G0 Z50.', 'M6', 'T1', 'G0 X5. Y5. S800 M3', 'G43 H4 Z50.', 'G1 Z-1. F50', 'G0 Z50.', 'M30',
      'O100', 'G91 G1 Z-1. F80', 'X4.', 'G90 G0 Z50.', 'M99', 'O1001', 'G91 G1 Z-1. F80', 'X6.', 'G90 G0 Z50.', 'M99', '',
    ]);
    // LinuxCNC의 H와 D는 공구 표의 공구 번호다: 같은 공구면 D도 함께 쓴다
    const l = 'G21 G90\nT5 M6\nG0 X0 Y0 S900 M3\nG43 H5 Z50.\nG41 D5 G1 X9. F90\nX20.\nG40 X30.\nG0 Z50.\nM30\n';
    expect(made([l.replace(/([THD])5/g, '$17'), l], { same: [['1:5', '0:7']], dialect: 'linuxcnc' }).text.split('\n').slice(10)).toEqual(['(PROGRAM 2 T7)', 'G53 G0 Z0.', 'G90 G17 G21 G40 G49 G80', 'G94', 'G55', 'G21 G90', 'G0 X0 Y0 S900 M3', 'G43 H7 Z50.', 'G41 D7 G1 X9. F90', 'X20.', 'G40 X30.', 'G0 Z50.', 'M30', '']);
  });

  it('앞 프로그램이 켜 둔 것(사이클 · G91 · G99 · G95 · 절삭유 · 주축)이 뒤 프로그램에 남지 않는다', () => {
    const a = 'G21 G90\nT1 M6\nG0 X0 Y0 S900 M3\nG43 H1 Z50.\nM8\nG95\nG99 G81 Z-5. R2. F0.1\nG91 X5.\nM5 M30\n';
    const b = 'G21\nT3 M6\nG0 X0 Y0 S500\nM3\nG43 H3 Z50.\nG81 Z-3. R1. F60\nX7.\nG80\nM30\n';
    const r = made([a, b]);
    // 처음 프로그램이 G98 · G94 · G54를 적지 않고 기댄다
    expect(r.text.split('\n').slice(0, 2)).toEqual(['G54', 'G21 G90']);
    expect(r.text.split('\n').slice(9, 21)).toEqual(['M5', '(PROGRAM 2 T3)', 'G80', 'M9', 'G91 G28 Z0.', 'G90 G17 G21 G40 G49 G80', 'G94 G98', 'G55', 'G21', 'T3 M6', 'G0 X0 Y0 S500', 'M3']);
  });

  it('끝 줄에 함께 적은 M9(M9 M30) 뒤에 온 공구에는 제 절삭유를 다시 켠다(627차 검토)', () => {
    const cut = (t: number, x: number, more = ''): string => `T${t} M6\nG0 G54 X${x}. Y0 S900 M3\nG43 H${t} Z50.${more}\nG1 Z-1. F90\nX${x + 9}.\nG0 Z50.\n`;
    const head = 'G21 G90 G17 G40 G49 G80\n';
    // 처음 프로그램의 T1은 앞의 T5가 켜 둔 M8에 기댄다. 모으면 그 앞에 둘째 프로그램의 끝(M9)이 온다
    // 659차: 끝에서 T0으로 주축을 비우는 프로그램도 같다. 앞 판은 M9를 옮겨 적고도 절삭유가 켜져 있다고 보아, 다시 읽고 합치기를 거절했다
    for (const end of ['', 'T0 M6\n']) {
      const r = made([`${head}${cut(5, 100, ' M8')}${cut(1, 100)}M30\n`, `${head}${cut(5, 0)}${cut(1, 0, ' M8')}${end}M9 M30\n`], { same: [['1:5', '0:5'], ['1:1', '0:1']] });
      expect(r.swaps).toEqual([4, 2]);
      const l = r.text.split('\n');
      expect(l.slice(l.lastIndexOf('M9') + 1).filter((x) => /M[789]\b/.test(x))).toEqual(['M8']);
    }
  });

  it('공구를 모아도 한 부품 안의 차례는 지키고 교환은 가장 적다. 깎는 자리가 겹치면 적은 차례대로 끝까지 깎는다', () => {
    const order = (...s: number[][]): string => end(orderOf(s)).list.map(([p, i]) => `${p}${i}`).join(' ');
    // 손셈: 1·2·3과 2·3·1 → 1 2 3 1(네 번), 1·2와 2·1 → 1 2 1(세 번)
    expect([order([1, 2, 3], [2, 3, 1]), order([1, 2], [2, 1]), order([1, 1], [2], [1])]).toEqual(['00 01 10 11 02 12', '00 01 10 11', '00 01 20 10']);
    const cut = (t: number, x: number): string => `T${t} M6\nG0 X${x}. Y0 S900 M3\nG43 H${t} Z50.\nG1 Z-1. F90\nX${x + 9}.\nG0 Z50.\n`;
    const [rough, fine] = [`G21 G90\n${cut(1, 0)}${cut(2, 0)}M30\n`, `G21 G90\n${cut(1, 2)}${cut(3, 2)}M30\n`];
    const same: [string, string][] = [['1:1', '0:1']];
    const says = (at: [number, number][]): string => made([rough, fine], { same, at }).order.map((x) => `${x.part + 1}T${x.tool}`).join(' ');
    expect([says([[0, 0], [100, 0]]), says([[0, 0], [0, 0]])]).toEqual(['1T1 2T1 1T2 2T3', '1T1 1T2 2T1 2T3']);
  });

  it('단위 코드가 아무 데도 없으면 끼우지 않고(기계의 설정을 따르는 글), 한쪽에만 있으면 적고 말한다', () => {
    const p = 'G90\nT1 M6\nG0 X0 Y0 S900 M3\nG43 H1 Z50.\nG1 Z-1. F90\nG0 Z50.\nM30\n';
    const says = (a: string, b: string): (string | undefined)[] => {
      const r = made([a, b]);
      return [r.text.split('\n').find((l) => l.startsWith('G90 G17')), r.notes.find((n) => n.text.startsWith('단위 코드'))?.text.slice(-18)];
    };
    expect([says(p, p), says(`G21\n${p}`, p), says(`G20\n${p}`, `G20 ${p}`)]).toEqual([['G90 G17 G40 G49 G80', undefined], ['G90 G17 G21 G40 G49 G80', 'mm로 읽어 G21을 적었습니다.'.slice(-18)], ['G90 G17 G20 G40 G49 G80', undefined]]);
  });

  it('급속이 다른 부품을 그 윗면보다 낮게 지나는 줄을 찾는다', () => {
    // 둘째 부품(X 40 ~ 60)의 위를 첫 부품의 급속이 Z-0.5로 지난다. Z50으로 지나는 것은 괜찮다
    const a = 'G21 G90\nT1 M6\nG0 X0 Y0 S900 M3\nG43 H1 Z50.\nG1 Z-1. F90\nX10.\nG0 Z-0.5\nX90.\nG1 Z-1.\nX99.\nG0 Z50.\nX0\nM30\n';
    const b = 'G21 G90\nT1 M6\nG0 X0 Y0 S900 M3\nG43 H1 Z50.\nG1 Z0 F90\nX10.\nG0 Z50.\nM30\n';
    const at: [number, number][] = [[0, 0], [45, 0]];
    const r = made([a, b], { at, order: 'part' });
    const boxes = r.docs.map((d, k) => boxOf(d, () => 5, at[k]!));
    expect(boxes[1]).toEqual({ min: [40, -5], max: [60, 5], top: 0 });
    expect(end(crossings(r.now, r, boxes, at, () => 5)).map((c) => `${r.now.moves.line[c.move]! + 1} ${c.part + 1}>${c.over + 1}`)).toEqual(['9 1>2']);
    expect(end(crossings(r.now, r, boxes, [[0, 0], null], () => 5))).toHaveLength(1);
  });

  it('정할 수 없는 것은 그 줄과 까닭을 말하고 짓지 않는다', () => {
    const base = 'G21 G90\nT4 M6\nG0 X0 Y0 S900 M3\nG43 H4 Z50.\nG1 Z-1. F90\nG0 Z50.\nM30\n';
    const list: [string, string, Ask?][] = [
      [base.replace('G21', 'G20'), '2:0 단위(inch · mm)가'],
      [base.replace('T4 M6', 'G92 X0 Y0\nT4 M6'), '2:2 G92로 원점을'],
      [base.replace('M30', 'G10 L2 P1 X0\nM30'), '2:7 G10으로 원점이나'],
      [base.replace('T4 M6\n', ''), '2:0 공구를 부르는 줄(T와 M6)이 없습니다.'],
      [base.replace(' M6', ''), '2:2 한쪽은 M6으로'],
      [base.replace('H4', 'H#1'), '2:4 공구나 보정, 좌표계의 번호를'],
      [base.replace('G0 Z50.\n', 'M98 P7\n'), '2:6 부프로그램 O7을(를)'],
      [base.replace('M6', 'M6 (A)').replace('G0 X0', 'G0 G55 X0').replace('G1 Z', 'G56 G1 Z'), '2:0 작업 좌표계를 여럿', { wcs: ['G54', null] }],
      [base, '2:0 다른 프로그램이 이미 G54을(를)', { wcs: ['G54', 'G54'] }],
    ];
    const wrong = list.flatMap(([text, want, ask]) => {
      const got = join([PLATE, text], ask);
      return typeof got === 'string' && got.startsWith(want) ? [] : [`${want}: ${typeof got === 'string' ? got : '지음'}`];
    });
    expect(wrong).toEqual([]);
    // 켠 채 끝난 G52와 반경 보정은 뒤에 다른 것이 이어질 때 멈춘다
    expect(join([base.replace('G0 Z50.', 'G52 X5.'), PLATE], { order: 'part' })).toMatch(/^1:6 G52을\(를\) 켠 채로/);
    expect(join([base.replace('G1 Z-1.', 'G1 G41 D4 X9. Z-1.'), PLATE], { order: 'part' })).toMatch(/^1:6 반경 보정을 켠 채로/);
  });
});

it('630차: 앞 공구가 멈춘 X · Y에 기대는 프로그램은 우연히 같은 자리에서 끝났어도 말하고, 그 자리를 알면 적어 준다', () => {
  const cut = (t: number, at: string, body = 'G1 Z-2. F100'): string => `T${t} M6\n${at}S900 M3\nG43 H${t} Z5.\n${body}\nG0 Z50.\n`;
  const one = (o: number, ...l: string[]): string => `O${o}\nG21 G90 G54\n${l.join('')}M30\n`;
  const ORIGIN = 'G0 X0 Y0\n';
  const A = one(1, cut(1, ORIGIN, 'G1 Z-2. F100\nX30.'), ORIGIN);
  const say = (...l: string[]): string => {
    const r = join([A, one(2, ...l)], { order: 'part' });
    return typeof r === 'string' ? r.replace(/(?<=않고 깎습니다|증분입니다).*/, '') : '지음';
  };
  expect([
    say(cut(2, '')),
    say(cut(2, 'G0 X5.\n')),
    say(cut(2, 'G91 G0 X5. Y5.\nG90\n')),
    say(cut(2, '', 'G1 X9. Y9. F500')),
    say(cut(2, ORIGIN)),
    say(cut(2, '', 'G99 G81 X0 Y0 Z-5. R2. F100\nG80')),
  ]).toEqual([
    '2:6 공구를 부른 뒤 X · Y의 자리를 적지 않고 깎습니다',
    '2:7 공구를 부른 뒤 Y의 자리를 적지 않고 깎습니다',
    '2:4 공구를 부른 뒤 처음 적은 X 값이 증분입니다',
    '2:6 공구를 부른 뒤 X · Y의 자리를 적지 않고 깎습니다',
    '지음',
    '지음',
  ]);
  // 모으면 T5가 제 프로그램의 T2 바로 뒤에 오지 않는다: X20 Y5를 적어 준다. 앞이 기계 끝에서 끝나면 모른다
  const B = one(1, cut(2, ORIGIN), cut(1, ORIGIN), cut(5, 'G0 X7. Y7.\n'), ORIGIN);
  const C = (end: string, body?: string): string => one(2, cut(2, 'G0 X20. Y5.\n'), end, cut(5, '', body));
  const same: [string, string][] = [['1:2', '0:2'], ['1:5', '0:5']];
  const got = made([B, C('')], { same });
  expect([/\(PROGRAM 2 T5\)[^]*\nG55\nG90 G0 X20\. Y5\.\nS900 M3/.test(got.text), got.notes.map((x) => x.text)]).toEqual([true, ['앞 공구가 멈춘 자리를 이어받던 공구는 그 자리를 적어 넣었습니다: T5 X20. Y5.']]);
  expect(made([B, C('', 'G91 X2.\nG90 G1 Z-2. F100')], { same }).text).toMatch(/G90 G0 X20\. Y5\.\nS900 M3\nG43 H5 Z5\.\nG91 X2\./);
  expect(join([B, C('G91 G28 X0 Y0\nG90\n')], { same })).toMatch(/^2:14 공구를 부른 뒤 X · Y/);
});

it('630차: 드릴과 탭이 한 구멍이라 X · Y를 다시 적은 줄이 처음에는 이동이 아니었어도 합친다(전에는 「다시 읽으니 다르다」로 거절)', () => {
  const part = (o: number, x: number): string => `O${o}\nG21 G90 G54\nT1 M6\nG0 X${x}. Y10. S1200 M3\nG43 H1 Z50.\nG99 G81 Z-15. R2. F120\nG80\nG0 Z50.\nT2 M6\nG0 X${x}. Y10. S400 M3\nG43 H2 Z10.\nG99 G84 Z-12. R5. F500\nG80\nG0 Z50.\nM30\n`;
  expect(made([part(1, 10), part(2, 30)], { same: [['1:1', '0:1'], ['1:2', '0:2']] }).swaps).toEqual([4, 2]);
});

it('630차: 첫 프로그램이 적지 않고 기대는 것을 뒤 프로그램이 다르게 켜면 파일의 처음에 적는다(파일을 다시 돌리면 첫 부품이 둘째 부품의 자리에서 깎이던 것)', () => {
  const SAFE = 'G21 G17 G40 G49 G80 G90 G94 G98';
  const prog = (head: string, more = ''): string => `%\nO1 (A)\n${head && `${head}\n`}T1 M6\nG0 X0. Y0. S900 M3\nG43 H1 Z50.\n${more}G1 Z-1. F90\nX9.\nG0 Z50.\nM30\n%\n`;
  /** 처음 프로그램의 머리 뒤에 더한 줄 */
  const top = (a: string, b: string, ask: Ask = {}): string => {
    const r = made([a, b], { order: 'part', ...ask });
    const l = r.text.split('\n');
    expect([l[0], l[1], r.notes.some((n) => n.text.includes('파일의 맨 앞에 적었습니다'))]).toEqual(['%', 'O1 (A)', /^(?:G9|G54|G69|G0|G80)/m.test(l.slice(2, l.indexOf(a.split('\n')[2]!)).join('\n'))]);
    return l.slice(2, l.indexOf(a.split('\n')[2]!)).join(' | ');
  };
  const full = prog(`${SAFE} G54`);
  const hole = (g: string): string => prog(SAFE, `${g}G81 Z-3. R2. F60\nX5.\nG80\n`);
  expect([
    top(full, full), top(prog(SAFE), full), top(prog(''), full), top(prog(SAFE), full, { wcs: ['G54', null] }),
    top(hole('').replace(' G98', ''), hole('G99 ')), top(prog(SAFE), prog(SAFE, 'G68 X0. Y0. R30.\nX5.\nG69\n')), top(prog(SAFE), prog(SAFE, 'G52 X5.\nX0.\nG52 X0.\n')),
    top(prog(SAFE.replace(' G80', '')).replace('G0 X0.', 'X0.'), hole('')), top(prog(SAFE), prog(`${SAFE} G95`).replace('F90', 'F0.1')),
  ]).toEqual(['', 'G54', 'G21 | G90 | G54', '', 'G98 | G54', 'G54 | G69', 'G54 | G52 X0. Y0. Z0.', 'G0 | G54', 'G54']);
  // 적힌 값이 없어 적어 줄 수 없는 것
  const why = (a: string): string => join([a, full], { order: 'part' }) as string;
  expect([why(full.replace(' F90', '')), why(full.replace(' S900', ''))]).toEqual([expect.stringMatching(/^1:7 이송\(F\)을 적지 않고/), expect.stringMatching(/^1:5 회전수\(S\)를 적지 않고/)]);
});
it('630차: 그 줄을 빼면 이어 다시 돌린 것이 처음과 다르다고 말한다', () => {
  const a = 'G21 G90\nT1 M6\nG0 X0. Y0. S900 M3\nG43 H1 Z50.\nG1 Z-1. F90\nX#500\nG0 Z50.\nM30\n';
  const r = made([a.replace('X#500', 'X9.'), a.replace('X#500', 'X9.')], { order: 'part' });
  const again = read(r.text.replace('G54\n', ''), 'fanuc', true);
  expect(rerunWhy(again, { ...r, source: r.source.slice(1) })).toMatchObject({ part: 0, line: 4, what: '다시 돌리기 작업 좌표계' });
  // 앞에서 넣지 않은 변수를 읽는데 뒤 프로그램이 넣는다: 글로는 막지 못하므로 견주기가 잡는다
  const v = join([a, `#500=20.\n${a}`], { order: 'part' }) as Made;
  expect(rerunWhy(v.now, v)).toMatchObject({ part: 0, line: 5 });
});
