/** 661차: 치수표의 칸에 적는 식(src/craft-formula.ts). 상자에서 식으로 지은 글은 tests/app/sizes660.test.ts에 있고, 무작위 식의 견줌은 README의 661차 문단에 있다. */
import { describe, expect, it } from 'vitest';
import { renamed, rowIn } from '../src/craft-formula';

const cols = (...names: string[]) => names.map((name) => ({ name, to: [] }));
/** 줄의 값들. 까닭이면 까닭과 이름 */
const row = (names: string[], cells: string[], texts: number[] = [], inch = false): string[] => rowIn(cells, cols(...names), (k) => !texts.includes(k), inch).map((q) => (q.ok ? q.text : q.name === undefined ? q.fault : `${q.fault} ${q.name}`));

describe('치수표의 식', () => {
  it('다른 열의 이름과 수를 곱하기 · 나누기부터 왼쪽에서 셈한다. 반올림하지 않은 값을 부르고, 상자에 넣을 값만 여섯째 자리까지 적는다', () => {
    expect(row(['폭', 'Depth', 'A', 'B', 'C', 'D', 'E'], ['50', '-12', '폭 ÷ 2', '=(폭－10)×0.5 - -2', '１００ / 폭 / 4 * 3', ' depth ', '폭/3'])).toEqual(['50', '-12', '25', '22', '1.5', '-12', '16.666667']);
    // 3으로 나눈 것을 세 번 더하면 꼭 50이다
    expect(row(['W', 'T', 'S'], ['50', 'W/3', 'T*3'])).toEqual(['50', '16.666667', '50']);
    expect(row(['W', 'X'], ['-(3 + 1) * 2', '0.1+0.2'])).toEqual(['-8', '0.3']);
    expect(rowIn(['50', 'W / 2'], cols('W', 'X'), () => true, false)).toEqual([{ ok: true, text: '50' }, { ok: true, text: '25', by: 'W / 2' }]);
  });
  it('없는 이름 · 빈 칸과 읽히지 않는 칸을 부른 것 · 글의 칸을 부른 것 · 0으로 나눈 것은 값을 내지 않는다', () => {
    expect(row(['폭', 'L', 'T'], ['폭2/2', '길이 - 10', '3*'])).toEqual(['name 폭2', 'name 길이', 'shape']);
    expect(row(['W', 'L', 'X', 'Y', 'Z'], ['', '1,500', 'W/2', 'L/2', 'X+1'])).toEqual(['empty', 'comma', 'ask-empty W', 'ask-bad L', 'ask-bad X']);
    expect(row(['T', 'W'], ['12', 'T*2'], [0])).toEqual(['12', 'ask-text T']);
    expect(row(['W', 'X', 'Y'], ['50', '1/(W-50)', 'X+1'])).toEqual(['50', 'zero', 'ask-bad X']);
    expect(row(['W', 'X', 'Y', 'Z', 'Q'], ['(W', '2 3', 'W W', '1,5+2', '12 mm + 1'])).toEqual(['shape', 'word', 'word', 'shape', 'name 12 mm']);
    expect(row(['W', 'X', 'Y', 'Z'], ['abc', '2)*(3', '()', '2+)'])).toEqual(['word', 'shape', 'shape', 'shape']);
  });
  it('서로 물고 도는 식은 그 열들만 돈다고 하고, 그것을 부른 열은 값을 낼 수 없다고 한다', () => {
    expect(row(['A', 'B', 'C', 'D', 'E'], ['B+1', 'C', 'A/2', 'A*2', 'E'])).toEqual(['loop', 'loop', 'loop', 'ask-bad A', 'loop']);
    expect(row(['D', 'A', 'B'], ['A', 'B', 'A'])).toEqual(['ask-bad A', 'loop', 'loop']);
  });
  it('뜻이 둘로 읽히는 것은 고르지 않는다: 연산이 든 이름, 수로 된 이름, 1과 2분의 1', () => {
    expect(row(['W', 'W-1', 'X', 'Y'], ['50', '7', 'W-1', 'W - 1'])).toEqual(['50', '7', 'vague W-1', '49']);
    expect(row(['W-1', 'X'], ['7', 'W-1'])).toEqual(['7', '7']);
    expect(row(['폭', '폭 1', 'X'], ['50', '8', '폭  1 / 2'])).toEqual(['50', '8', '4']);
    expect(row(['10', 'X'], ['3', '10*2'])).toEqual(['3', 'vague 10']);
    expect(row(['A', 'B', 'C', 'D', 'E'], ['1-1/2', '1 - 1/2', '1+1/2', '3/8', '2*(3-1/4)'], [], true)).toEqual(['mixed', '0.5', '1.5', '0.375', 'mixed']);
    expect(row(['A', 'B'], ['6', 'A-1/2'])).toEqual(['6', '5.5']);
  });
  it('열의 이름을 바꾸면 그 이름을 부른 데만 바꾼다', () => {
    const l = cols('W', 'L');
    expect(['W / 2 + l - w', 'L*2', '12', 'WW/2', '=W'].map((t) => renamed(t, l, 0, '폭'))).toEqual(['폭 / 2 + l - 폭', 'L*2', '12', 'WW/2', '폭']);
  });
});
