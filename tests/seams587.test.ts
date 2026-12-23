/**
 * 587차: 회전축을 돌려 세운 자리·기울인 평면·선반에서 프로그램이 바뀌는 곳(src/compare.ts seamsOf).
 * 공정 둘을 나눈 프로그램과 합친 프로그램을 자세마다, 합친 꼴마다 견준다. 앞에서처럼 높게 건너가면 세지 않고, 낮게 건너가거나 낮은 데서 회전축을 돌리면 차이다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { comparePaths, DIFF_TURN, PLACE_ROW, runAll, type PathCompare } from '../src/compare';
import { chainNcFiles } from '../src/index';

const bytes = (l: readonly string[]): Uint8Array => new TextEncoder().encode(l.join('\n') + '\n');
const nc = (l: readonly string[]) => parseForView('a.nc', bytes(l), { turns: true }).nc!;
const chain = (parts: readonly (readonly string[])[]) => parseForView('op.nc', chainNcFiles(parts.map((l, k) => [{ name: `OP${k + 1}0.nc`, bytes: bytes(l) }])), { turns: true }).nc!;

/** 자세: 켜는 줄, 끄는 줄(원점으로 물러나기 앞), 공정 끝에서 되돌리는 회전축 */
interface Stance {
  on: string[];
  off?: string[];
  rest: string[];
}
const STANCES: Record<string, Stance> = {
  위: { on: [], rest: [] },
  B: { on: ['G0 B90.'], rest: ['G0 B0'] },
  A: { on: ['G0 A-90.'], rest: ['G0 A0'] },
  C: { on: ['G0 C120.'], rest: ['G0 C0'] },
  평면: { on: ['G68.2 X5. Y5. Z0 I90. J30. K0', 'G53.1'], off: ['G69'], rest: ['G0 A0 B0 C0'] },
};
const MODAL = ['G21 G90 G17 G40 G49 G80', 'T1 M6', 'S900 M3'];
const HOME = ['G91 G28 Z0', 'G90'];
const down = (s: Stance): string => (s.off ? 'G0 Z50.' : 'G43 H1 Z50.');
const CUT = [['Z2.', 'G1 Z-4. F300', 'X24. F600'], ['Z2.', 'G1 Z-6. F300', 'Y44. F600']];
const AT = ['G0 X11. Y12.', 'G0 X41. Y32.'];
const file = (k: 0 | 1, s: Stance, rest: boolean): string[] => ['%', `O${k + 1}`, ...MODAL, 'G54 G0 X0 Y0', ...s.on, AT[k]!, down(s), ...CUT[k]!, 'G0 Z50.', ...(s.off ?? []), ...HOME, ...(rest ? s.rest : []), 'M30', '%'];
/** 두 공정을 한 프로그램으로: mid = 앞 공정의 절삭 뒤부터 다음 절삭의 접근 앞까지 */
const joined = (s: Stance, mid: readonly string[], t: Stance, rest: boolean): string[] => ['%', 'O9', ...MODAL, 'G54 G0 X0 Y0', ...s.on, AT[0]!, down(s), ...CUT[0]!, ...mid, ...CUT[1]!, 'G0 Z50.', ...(t.off ?? []), ...HOME, ...(rest ? t.rest : []), 'M30', '%'];
const bits = (r: PathCompare): number[] => Array.from({ length: r.count }, (_, k) => r.places[k * PLACE_ROW + 7]!);
/** 앞뒤를 바꿔도 같은 결과인지 함께 본다 */
const told = (parts: readonly string[][], one: readonly string[]): [number, number] => {
  const [a, b] = [chain(parts), nc(one)];
  const [r, back] = [runAll(comparePaths(a, b)), runAll(comparePaths(b, a))];
  return r.count === back.count && r.seams.length === back.seams.length && ![...r.stateA].some((v, i) => v === 1 && r.a.cut[i]) ? [r.count, r.seams.length / 4] : [-1, -1];
};

describe('돌려 세운 자리의 이은 자리', () => {
  it('같은 자세로 이으면: 접근 높이로 건너간 것은 세지 않고 더 낮게 건너간 것은 차이다', () => {
    const got: Record<string, unknown> = {};
    for (const [name, s] of Object.entries(STANCES))
      for (const rest of s.off ? [true] : [true, false]) {
        const files = [file(0, s, rest), file(1, s, rest)];
        const to = (z: string): [number, number] => told(files, joined(s, [`G0 Z${z}`, AT[1]!], s, rest));
        got[`${name}${rest ? '' : ' 돌아오지 않음'}`] = { 접근: to('50.'), 위로: to('80.'), 낮게: to('45.')[0] > 0, 바로: to('2.')[0] > 0 };
      }
    const want = { 접근: [0, 1], 위로: [0, 1], 낮게: true, 바로: true };
    expect(got).toEqual(Object.fromEntries(Object.keys(got).map((k) => [k, want])));
    expect(Object.keys(got).length).toBe(9);
  });

  it('자세가 바뀌면: 원점 높이에서 돌린 것은 세지 않고, 접근 높이에서 돌리면 차이다', () => {
    const got: string[] = [];
    let n = 0;
    for (const [p, s] of Object.entries(STANCES))
      for (const [q, t] of Object.entries(STANCES)) {
        if (p === q || s.off || t.off) continue;
        const files = [file(0, s, true), file(1, t, true)];
        const [home, low] = [told(files, joined(s, ['G0 Z50.', ...HOME, ...s.rest, ...t.on, AT[1]!, down(t)], t, true)), told(files, joined(s, ['G0 Z50.', ...s.rest, ...t.on, AT[1]!], t, true))];
        n++;
        if (home[0] !== 0 || home[1] !== 1 || !(low[0] > 0) || low[1]) got.push(`${p} → ${q}: ${home} ${low}`);
      }
    expect([n, got]).toEqual([12, []]);
  });

  it('공정마다 0도로 되돌린 것을 곧장 돌린 것은 세지 않고, 가지 않던 각을 거치면 차이다', () => {
    const [s, t] = [{ on: ['G0 B180.'], rest: ['G0 B0'] }, { on: ['G0 B90.'], rest: ['G0 B0'] }];
    const files = [file(0, s, true), file(1, t, true)];
    const via = (...spin: string[]) => runAll(comparePaths(chain(files), nc(joined(s, ['G0 Z50.', ...HOME, ...spin, AT[1]!, down(t)], t, true))));
    expect(via('G0 B90.').count).toBe(0);
    expect(bits(via('G0 B-90.', 'G0 B90.'))).toEqual([DIFF_TURN]);
  });

  it('깎은 각이 다르거나 그 사이에 값만 바꾼 각(G92)이 있으면 보지 않는다', () => {
    const { B } = STANCES;
    const files = [file(0, B!, false), file(1, B!, false)];
    expect(told(files, joined(B!, ['G0 Z50.', AT[1]!], B!, false))).toEqual([0, 1]);
    expect(told(files, joined(B!, ['G0 Z50.', ...HOME, 'G0 B80.', AT[1]!, down(B!)], B!, false))[0]).toBeGreaterThan(0);
    expect(told(files, joined(B!, ['G0 Z50.', 'G92 B90.', AT[1]!], B!, false))[1]).toBe(0);
  });

  it('평면을 끄고 원점으로 곧장 물러난 뒤 다른 자세로 가면 세지 않고, 물러나기 앞에 옆으로 가거나 회전축을 돌리면 차이다', () => {
    const { 평면: s } = STANCES;
    for (const name of ['위', 'B', 'A', 'C']) {
      const t = STANCES[name]!;
      const files = [file(0, s!, true), file(1, t, true)];
      const to = (...mid: string[]): [number, number] => told(files, joined(s!, ['G0 Z50.', ...mid, ...t.on, AT[1]!, down(t)], t, true));
      expect([name, to('G69', ...HOME, ...s!.rest)], name).toEqual([name, [0, 1]]);
      const bad = [to('G69', 'G0 X41. Y32.', ...HOME, ...s!.rest), to('G69', ...s!.rest, ...HOME), to('G69', ...s!.rest)];
      expect(bad.map(([n, seams]) => [n > 0, seams]), name).toEqual([[true, 0], [true, 0], [true, 0]]);
    }
  });

  // 588차: 평면 안의 높이는 도는 순간의 X·Y와 기계의 꼴(머리가 도는가, 테이블이 도는가)에 달렸는데 파일에는 없다 — 같다고 할 수 있는 것은 같은 X·Y에서 들어갈 때뿐이다
  it('원점에서 다른 평면으로 바로 들어가면: 같은 X·Y에서 들어간 것은 차이가 없고, 다른 X·Y에서 들어간 것과 길이 보정이 남은 것은 차이로 둔다', () => {
    const [t, u] = [STANCES['평면']!, { on: ['G68.2 X5. Y5. Z0 I0. J45. K0', 'G53.1'], off: ['G69'], rest: ['G0 A0 B0 C0'] }];
    const got = Object.entries({ ...STANCES, 다른평면: u }).filter(([, s]) => s !== t).map(([name, s]) => {
      const files = [file(0, s, true), file(1, t, true)];
      const to = (...pre: string[]): [number, number] => told(files, joined(s, ['G0 Z50.', ...(s.off ?? []), ...HOME, ...s.rest, ...pre, ...t.on, AT[1]!, down(t)], t, true));
      return [name, to('G49', 'G0 X0 Y0'), to('G49'), to('G49', 'G0 Y20.'), to('G0 X0 Y0')];
    });
    // 평면에서 온 것은 G43을 켠 적이 없어 남은 길이 보정도 없다
    expect(got).toEqual(['위', 'B', 'A', 'C', '다른평면'].map((name) => [name, [0, 0], [1, 0], [1, 0], [name === '다른평면' ? 0 : 1, 0]]));
  });

  it('추정 안전 높이가 달라도 기울인 평면에 들어가는 급속은 같다', () => {
    const { 평면: s } = STANCES;
    // 앞에서 높은 구멍 하나를 뚫었으면 G28의 추정 높이가 달라진다. 구멍을 빼도 그 뒤의 평면은 그대로다
    const hole = ['G0 X70. Y70.', 'G43 H1 Z190.', 'G1 Z180. F300', 'G0 Z190.', 'G49', ...HOME];
    const one = (l: readonly string[]): string[] => ['%', 'O1', ...MODAL, ...HOME, ...l, ...file(0, s!, true).slice(5)];
    const r = runAll(comparePaths(nc(one(hole)), nc(one([]))));
    expect([r.removed, r.added, r.count]).toEqual([4, 0, 1]);
  });
});

describe('선반의 이은 자리', () => {
  const op = (k: number, near: string, cut: string[], away: string[]): string[] => ['%', `O${k}`, 'G21 G40 G99', 'T0101', 'G97 S900 M3', 'G0 X100. Z50.', near, ...cut, ...away, 'M30', '%'];
  const [a, b] = [['G1 Z-15. F0.2', 'X55.', 'G0 Z2.'], ['G1 Z-9. F0.2', 'X35.', 'G0 Z2.']];
  const BACK = ['G0 X100. Z50.', 'G28 U0 W0'];
  const parts = [op(1, 'G0 X50. Z2.', a, BACK), op(2, 'G0 X30. Z2.', b, BACK)];
  const one = (...mid: string[]): string[] => ['%', 'O9', 'G21 G40 G99', 'T0101', 'G97 S900 M3', 'G0 X100. Z50.', 'G0 X50. Z2.', ...a, ...mid, ...b, ...BACK, 'M30', '%'];

  it('나눈 쪽도 지난 길로만 이으면 세지 않고, 지나지 않은 길로 이으면 차이다', () => {
    expect(chain(parts).lathe).toBe(true);
    expect(told(parts, one('G0 X100. Z50.', 'X30. Z2.'))).toEqual([0, 1]);
    // 소재 앞에서 곧장 · 다른 자리로 비켜서 · 축마다 따로
    const got = [one('G0 X30.'), one('G0 X90. Z40.', 'X30. Z2.'), one('G0 X100.', 'Z50.', 'X30. Z2.')].map((l) => told(parts, l));
    expect(got.map(([n, seams]) => [n > 0, seams])).toEqual([[true, 0], [true, 0], [true, 0]]);
  });

  it('공구를 다른 자리에서 바꾸면 차이다', () => {
    const two = [parts[0]!, parts[1]!.map((l) => l.replace('T0101', 'T0202'))];
    // 나눈 쪽은 원점에서 바꾼다
    expect(told(two, one('G0 X100. Z50.', 'T0202', 'X30. Z2.'))[1]).toBe(0);
  });
});
