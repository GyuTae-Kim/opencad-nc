/**
 * 626차: 줄 번호 다시 매기기(src/renumber.ts)와, 지은 파일의 공구 교환까지 견주기(src/place.ts checkPlaced). 답은 손으로 적었다.
 */
import { expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import type { NcPayload } from '../src/app/protocol';
import { makeJoined, seatedMoves } from '../src/join';
import { checkPlaced, makePlaced, type PlaceAsk } from '../src/place';
import { makeNumbered, type NumberAsk } from '../src/renumber';

const bytes = (t: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(t);
const end = <T>(g: Generator<void, T>): T => {
  let s = g.next();
  while (!s.done) s = g.next();
  return s.value;
};
const read = (t: string, o: object = {}): NcPayload => parseForView('a.nc', bytes(t), { dialect: 'fanuc', ...o } as never).nc!;
/** 새 글(다시 읽은 이동이 처음과 같을 때), 짓지 않았으면 「줄 까닭」 */
function number(text: string, o: object = {}, ask: NumberAsk = { start: 10, step: 10 }): string {
  const was = read(text, o);
  const r = end(makeNumbered(was, bytes(text), ask));
  if (!r.ok) return `${r.whys[0]!.line + 1} ${r.whys[0]!.text}`;
  const now = new TextDecoder().decode(r.made.bytes);
  const said = end(checkPlaced(was, read(now, o), r.made));
  return 'text' in said ? said.what : now;
}

it('머리에 N이 있는 줄만 차례대로 매기고, 번호를 가리키는 값을 함께 고친다', () => {
  expect(number('N1 G21 G90\nT1 M6\nn5 G0 X5.\n/N7 X9. (N1)\nN9 M30\n')).toBe('N10 G21 G90\nT1 M6\nn20 G0 X5.\n/N30 X9. (N1)\nN40 M30\n');
  // 앞을 0으로 채워 적는 파일이면 자릿수를 맞춘다. 가리키는 값에는 채우지 않는다
  expect(number('N0980 G21\nGOTO 1000\nN0990 G0 X5.\nN1000 M30\n')).toBe('N0010 G21\nGOTO 30\nN0020 G0 X5.\nN0030 M30\n');
  expect(number('N1 G21\nN2 G0 X5.\nN3 M30\n', {}, { start: 100, step: 5 })).toBe('N100 G21\nN105 G0 X5.\nN110 M30\n');
  // 프로그램마다 같은 번호가 있으면 제 프로그램의 줄, M99 P는 부른 쪽의 줄
  expect(number('O1\nN1 G21\nM98 P2\nGOTO 9 (GOTO 1)\nN70 G0 X1.\nN9 M30\nO2\nN1 G0 X5.\nIF [1 EQ 1] GOTO 9\nG0 X7.\nN9 M99 P70\n')).toBe('O1\nN10 G21\nM98 P2\nGOTO 30 (GOTO 1)\nN20 G0 X1.\nN30 M30\nO2\nN40 G0 X5.\nIF [1 EQ 1] GOTO 50\nG0 X7.\nN50 M99 P20\n');
  expect(number('G21\nT1 M6\nG0 X0 Y0\nM97 P100 L2\nM30\nN100 G91 G1 X5. F90\nG90 M99\n', { dialect: 'haas' })).toBe('G21\nT1 M6\nG0 X0 Y0\nM97 P10 L2\nM30\nN10 G91 G1 X5. F90\nG90 M99\n');
  // 선반의 G71 · G70만 줄을 가리킨다. G74의 Q와 G76의 P Q는 값이다
  const turn = (a: string, b: string, c: string): string => `G21\nT0101\nG97 S900 M3\nG0 X50. Z2.\nG71 U2. R1.\nG71 P${a} Q${b} U0.5 W0.1 F0.2\nN${a} G0 X20.\nG1 Z-20. F0.1\nN${b} X50.\nG70 P${a} Q${b}\nG0 X20. Z2.\nG74 R1.\nG74 Z-20. Q5000 F0.1\nN${c} M30\n`;
  expect(number(turn('100', '200', '300'), { lathe: true })).toBe(turn('10', '20', '30'));
});

it('어느 줄을 가리키는지 정할 수 없으면 그 줄과 까닭을 말하고 짓지 않는다', () => {
  const list: [string, string, NumberAsk?][] = [
    ['G21\nG0 X5.\nM30\n', '0 줄 번호(N)가 있는 줄이'],
    ['N1 G21\nGOTO #5\nN2 M30\n', '2 번호를 변수나 식으로'],
    ['N1 G21\nGOTO 8\nN2 M30\n', '2 가리키는 N8이'],
    ['N1 G21\nGOTO 2\nN2 G0 X1.\nN2 M30\n', '2 N2이(가) 여러 줄에'],
    ['O1\nM98 P2\nN70 G0 Y5.\nM30\nO2\nN70 G0 X5.\nM99 P70\n', '7 N70이(가) 여러 줄에'],
    ['N1 G21\nG10 L50\nN1221 P1 R0\nG11\nN2 M30\n', '2 G10으로 매개변수를'],
    ['N1 G21\nM98 P2 Q5\nN5 M30\nO2\nM99\n', '2 M98에 Q나 H가'],
    ['N1 G21\nN2 G0 X1.\nN3 M30\n', '0 마지막 번호가 다섯 자리를 넘습니다(N120001)', { start: 1, step: 60000 }],
  ];
  expect(list.map(([t, , ask]) => number(t, {}, ask)).filter((got, i) => !got.startsWith(list[i]![1]))).toEqual([]);
});

const ONE = 'G21 G90\nT3 M6\nG0 X0 Y0 S900 M3\nG43 H3 Z50.\nG1 Z-1. F90\nX9.\nG0 Z50.\nT4 M6\nG0 X0 Y0 S900 M3\nG43 H4 Z50.\nG1 Z-1. F90\nX9.\nG0 Z50.\nM30\n';
it('파일의 첫 공구를 부르는 M6이 빠지면 이동이 모두 같아도 다르다고 한다', () => {
  const doc = read(ONE);
  const joined = end(makeJoined([{ doc, bytes: bytes(ONE), box: null }, { doc, bytes: bytes(ONE), box: null }], { order: 'part', wcs: [null, 'G55'], same: new Map([['1:3', '0:3'], ['1:4', '0:4']]) }));
  const ask: PlaceAsk = { move: [10, 0, 0], turn: 0, center: [0, 0], mirror: null, mirrorAt: 0, count: [2, 1], pitch: [50, 0], order: 'part', only: null, way: 'write' };
  const placed = end(makePlaced(doc, bytes(ONE), ask));
  if (!joined.ok || !placed.ok) throw new Error('짓지 않음');
  const allow = (): boolean => true;
  for (const { made } of [joined, placed]) {
    const text = new TextDecoder().decode(made.bytes);
    const says = (t: string): unknown => {
      const r = end(checkPlaced(doc, read(t), made, allow));
      return 'text' in r ? `${r.what} ${r.line + 1}` : 'moves' in r;
    };
    expect([says(text), says(text.replace('T3 M6', 'T3 M3'))]).toEqual([true, '공구 교환 2']);
  }
  expect([joined.made.changes.map((x) => x[1]), placed.made.changes!.map((x) => x[1])]).toEqual([[3, 4, 3, 4], [3, 4, 3, 4]]);
});

it('합친 파일의 이동을 부품을 놓은 자리로 옮긴다: 건너가는 급속은 앞 부품에서 뒤 부품으로', () => {
  const doc = read(ONE);
  const r = end(makeJoined([{ doc, bytes: bytes(ONE), box: null }, { doc, bytes: bytes(ONE), box: null }], { order: 'part', wcs: [null, 'G55'], same: new Map([['1:3', '0:3'], ['1:4', '0:4']]) }));
  if (!r.ok) throw new Error('짓지 않음');
  const now = read(new TextDecoder().decode(r.made.bytes));
  const { points, part } = seatedMoves(now, r.made, [[0, 0], [100, 40]]);
  const over = Array.from(part).findIndex((k, i) => k === 1 && part[i - 1] === 0);
  const at = (i: number): number[] => Array.from(points.subarray(i * 3, i * 3 + 2));
  expect([at(over), at(over + 1)]).toEqual([[9, 0], [100, 40]]);
});
