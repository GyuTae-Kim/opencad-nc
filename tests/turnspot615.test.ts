/**
 * 615차: 선반에서 보통보다 많이 깎는 곳(src/sim/turn-spots.ts). 답은 절입 × 한 바퀴에 나아가는 거리의 손셈이다.
 * 네 컨트롤러의 꼴로 지은 무작위 프로그램에 결함을 하나씩 넣거나 넣지 않고 견준 것은 README 615차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { cutSpeeds } from '../src/sim/load';
import { TurnEngine } from '../src/sim/turn';
import { turnComp, turnFeeds, turnJobs, turnStock, turnToolRows } from '../src/sim/turn-setup';
import { sourceLine } from '../src/text';

const BAR = { outer: 25, inner: 0, back: -100, front: 0 };
/** [줄, 배수] · 확실하지 않아 적지 않은 수(소재 · 깎지 않은 이동) */
function spots(text: string, stock: typeof BAR | null = BAR): [string[], number, number] {
  const nc = parseForView('a.nc', new TextEncoder().encode(text), { lathe: true }).nc!;
  const line = (i: number): string => sourceLine(nc.source, i);
  const rows = turnToolRows(nc, line, nc.source.lineCount, {});
  const m = nc.moves;
  const engine = new TurnEngine({ moves: { ...m, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep }, speed: cutSpeeds(m, nc.arcs, nc.timeline), feed: turnFeeds(m), jobs: turnJobs(nc, line).at, threads: new Int32Array(0), tools: rows, stock: stock ?? turnStock(nc, rows)!, guess: !stock, comp: turnComp(nc, rows, 0.0005), tol: 0.01 }, false);
  engine.advance({ move: m.count, frac: 0 });
  const { spots: list, unsure } = engine.facts;
  return [list.map((s) => `${m.line[s.move]! + 1} ${s.times.toFixed(1)}`), unsure.stock, unsure.skip];
}
const H = '(T0101 OD R0.8)\n(T0202 OD FINISH R0.4)\nG21 G99 G97 S1000 M3\nT0101\nG0 X50 Z2\n';
/** 층마다 네 줄(깎는 줄은 둘째) */
const layers = (xs: number[], z = -40, f = 0.25): string => xs.map((x) => `G0 X${x}\nG1 Z${z} F${f}\nG0 U1\nZ2\n`).join('');

describe('선반에서 많이 깎는 곳', () => {
  it('고른 층, 황삭 뒤의 다듬기, 두 곳을 저마다 황삭하고 다듬은 것, 고정 회전수로 깎는 앞면은 말하지 않는다', () => {
    const none = [[], 0, 0];
    expect(spots(`${H}${layers([46, 42, 38, 37.4])}M30`)).toEqual(none);
    expect(spots(`${H}${layers([46, 42, 41.4], -20)}${layers([38, 34, 33.4], -10)}M30`)).toEqual(none);
    // 부피율은 바깥에서 안으로 0까지 줄지만 칩의 단면은 같다
    expect(spots(`${H}${[-1, -2, -3].map((z) => `G0 X52 Z${z}\nG1 X-1.6 F0.2\nG0 Z2\n`).join('')}M30`)).toEqual(none);
    // G71의 마지막 길은 층의 계단을 걷는다. 다듬는 길의 끝은 턱의 여유까지 깎는다
    expect(spots(`${H}G71 U2 R0.5\nG71 P1 Q2 U0.4 W0.1 F0.25\nN1 G0 X10\nG1 Z0\nX40 Z-30\nZ-40\nN2 X50\nG0 X100\nT0202\nG0 X52 Z2\nG70 P1 Q2 F0.1\nG0 X100\nM30`)).toEqual(none);
  });

  it('빠뜨린 층, 앞 공구가 멈춘 데를 지나는 다듬기, 소재가 커서 깊어진 첫 층, 소수점을 빠뜨린 이송', () => {
    expect(spots(`${H}${layers([46, 42, 34, 30])}M30`)).toEqual([['15 2.0'], 0, 0]);
    // 여유 0.2로 가다가 황삭이 없는 데서 반지름 17 → 25: 40배
    const over = `T0202\nG0 X34 Z2\nG1 Z-36 F0.1\nX52\nG0 Z2\nM30`;
    expect(spots(`${H}${layers([46, 42, 38, 34.4], -30)}G0 X100\n${over}`)).toEqual([['25 40.0'], 0, 0]);
    expect(spots(`${H}${layers([46, 42, 38, 34])}M30`, { ...BAR, outer: 28 })).toEqual([['7 2.5'], 0, 0]);
    expect(spots(`${H}${layers([46, 42])}${layers([38], -40, 2.5)}${layers([34])}M30`)).toEqual([['15 10.0'], 0, 0]);
  });

  it('턱의 길이가 창의 몇 배로 떨어지지 않아도 절입은 턱의 것이다(걸친 창의 얕은 값이 아니다)', () => {
    const wrong = [35, 35.3, 35.6, 36, 36.4, 37.7].flatMap((z) => {
      const [got] = spots(`${H}${layers([46, 42, 38, 34.4], -30)}G0 X100\nT0202\nG0 X34 Z2\nG1 Z-${z} F0.1\nX52\nG0 Z2\nM30`);
      return got.join() === '25 40.0' ? [] : [`${z}: ${got.join()}`];
    });
    expect(wrong).toEqual([]);
  });

  it('소재의 크기를 어림했으면 처음 겉을 깎는 곳은 적지 않고 센다. 앞서 깎은 겉이면 적는다. 크기를 모르는 공구의 뒤도 센다', () => {
    const over = `T0202\nG0 X34 Z2\nG1 Z-36 F0.1\nX52\nG0 Z2\nM30`;
    expect(spots(`${H}${layers([46, 42, 38, 34.4], -30)}G0 X100\n${over}`, null)).toEqual([[], 1, 0]);
    // 반지름 23까지는 앞에서 깎았으므로 확실하다: 17 → 23이 30배
    expect(spots(`${H}${layers([46], -50)}${layers([42, 38, 34.4], -30)}G0 X100\n${over}`, null)).toEqual([['25 30.0'], 0, 0]);
    expect(spots(`(T0303 GROOVE)\nG21 G99 G97 S1000 M3\nT0303\nG0 X52 Z-60\nG1 X30 F0.1\nG0 X60\n${H}${layers([46, 42, 34, 30])}M30`)).toEqual([[], 0, 1]);
  });
});
