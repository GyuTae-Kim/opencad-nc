/**
 * 600차: 낮은 탭의 부피(src/sim/frame.ts rim). 부품 60 × 40 × 20을 지름 6으로 딴 프로그램이 앞변에서 날의 중심으로 10만큼 h 올라간다.
 * 남은 살은 (10 × 6 − 지름 6인 원) × h다. 전에는 홈의 폭을 벽 바로 밖의 살핌 점까지로 보아, 그 틈의 온 높이 틀이 탭에 들었다(0.5 mm 탭이 33%까지 컸다)
 */
import { expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { goalSetup } from '../src/app/shape-setup';
import { MAX_GRID_NODES } from '../src/sim/grid';
import type { SimBox } from '../src/sim/setup';
import { shapeReplies } from '../src/sim/shape-protocol';
import { lookStl, readStl } from '../src/sim/target';
import { binary, boxes } from './stl-parts';

it('0.5 mm 탭도 온 높이의 탭도 부피가 손셈과 2% 안에서 같다', () => {
  const part = readStl(binary(boxes([[0, 0, -20, 60, 40, 0, 1]])));
  const off = [0.5, 1, 20].map((h) => {
    const text = `%\nO1\n(T1 D=6. CR=0. - FLAT END MILL)\nG21 G90 G17 G54\nT1 M6\nG0 X-3 Y-3\nZ5\nG1 Z-20 F200\nX25.3\nZ${h - 20}\nX35.3\nZ-20\nX63\nY43\nX-3\nY-3\nG0 Z5\nM30\n%\n`;
    const r = parseForView('a.nc', new TextEncoder().encode(text), {});
    const { ready } = goalSetup({ nc: r.nc!, mpr: null, scene: r.scene }, lookStl(part, null, MAX_GRID_NODES), { unit: 'mm', shift: [0, 0, 0], tol: 0.05 }, { tools: {}, stock: () => ({ min: [-15, -15, -20], max: [75, 55, 0] }) as unknown as SimBox, wcs: (v) => `G${54 + v}`, phone: false, cells: 120 });
    if (!('input' in ready)) throw new Error(JSON.stringify(ready));
    const got = [...shapeReplies(ready.input, part)].flatMap((m) => (m.type === 'done' ? m.result.places : []));
    expect(got.map((p) => p.tab)).toEqual([true]);
    return got[0]!.volume / ((60 - 9 * Math.PI) * h) - 1;
  });
  expect(off.filter((v) => Math.abs(v) > 0.02)).toEqual([]);
});
