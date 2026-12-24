/**
 * 595차: 목표 모양을 OBJ로 읽기(src/sim/target-read.ts)와, 삼각형의 차례나 단위의 끝자리만 다른 같은 부품에 같은 말을 하기(src/sim/target.ts goalPoints · shape.ts closer · frame.ts).
 * 답은 손으로 적은 상자의 삼각형과, 그것을 STL로 적어 견준 말이다. 3MF는 tests/target595.test.ts
 */
import { describe, expect, it } from 'vitest';
import { MAX_GRID_NODES } from '../src/sim/grid';
import { lookStl, readStl } from '../src/sim/target';
import { onlyPart, readTarget } from '../src/sim/target-read';
import { HEAD, NC, PART, STOCK, compare, listed, path, truth, type Options } from './goal-run';
import { bytes, item, model, obj, solid, threemf } from './mesh-files';
import { binary, bored, boxes, moved, type Tri } from './stl-parts';

describe('595차: OBJ', () => {
  it('네모 · 음수 번호 · 칸의 꼴 · 색 · 줄 끝 · 지수 · 이음 · 앞질러 적은 면: STL로 적은 것과 같다', async () => {
    const plain = obj(PART);
    const [v, f] = [plain.split('\n').filter((l) => l.startsWith('v')), plain.split('\n').filter((l) => l.startsWith('f'))];
    const n = v.length;
    const FILES: [string, string][] = [
      ['삼각형', plain],
      ['네모', obj(PART, { quads: true })],
      ['음수 번호', obj(PART, { quads: true, back: true })],
      ...(['/1', '//1', '/1/1'] as const).map((s): [string, string] => [`v${s}`, `vt 0 0\nvn 0 0 1\n${obj(PART, { corner: (k) => `${k}${s}` })}`]),
      ['색과 w', plain.replace(/^(v .*)$/gm, '$1 0.5 0.25 1').replace(' 0.5 0.25 1', ' 1')],
      ['CRLF', obj(PART, { eol: '\r\n' })],
      ['CR', obj(PART, { eol: '\r' })],
      ['지수', v.map((l) => l.replace(/-?\d+/g, (x) => Number(x).toExponential(3).toUpperCase())).concat(f).join('\n')],
      ['이음과 주석', `# OBJ\nmtllib a.mtl\n${v.join(' # p\n')}\nusemtl red\ns 1\n${f.map((l) => l.replace(/ (\d+)$/, ' \\\n $1 # q')).join('\n')}`],
      ['면이 먼저', [...f, ...v].join('\n')],
      // 음수 번호는 그 줄까지의 꼭짓점에서 센다
      ['면마다 꼭짓점을 새로', PART.map((t) => `${[0, 3, 6].map((k) => `v ${t.slice(k, k + 3).join(' ')}`).join('\n')}\nf -3 -2 -1`).join('\n')],
    ];
    expect(n).toBeGreaterThan(10);
    const want = compare(NC, readStl(binary(PART)), STOCK).said;
    const off: string[] = [];
    for (const [name, t] of FILES) {
      const stl = await readTarget(bytes(t));
      if (stl.bad || stl.file!.unit || !stl.file || stl.file.parts.length) off.push(`${name}: ${JSON.stringify(stl.file)}`);
      // 네모를 나누는 대각선은 다를 수 있어 말만 견준다
      if (!t.match(/^f( \S+){4}$/m) && listed(stl).join('\n') !== truth(PART).join('\n')) off.push(`${name}: 삼각형`);
      const got = compare(NC, stl, STOCK);
      if (got.said !== want || got.doubts.length) off.push(`${name}: ${got.said} ${got.doubts}`);
    }
    expect(off).toEqual([]);
    expect(FILES).toHaveLength(13);
  });

  it('오목한 여러 각 면은 어느 꼭짓점부터 적었든 같은 삼각형이고, 넓이와 방향이 맞다', async () => {
    // ㄷ 모양 40 × 30에서 위 16 × 18을 뺀 것, 높이 6
    const RING = [[0, 0], [40, 0], [40, 30], [28, 30], [28, 12], [12, 12], [12, 30], [0, 30]];
    const write = (s: number): string => {
      const at = (k: number): number => ((k + s) % 8) + 1;
      return [...[0, -6].flatMap((z) => RING.map(([x, y]) => `v ${x} ${y} ${z}`)), `f ${RING.map((_, k) => at(k)).join(' ')}`, `f ${RING.map((_, k) => at(7 - k) + 8).join(' ')}`, ...RING.map((_, k) => `f ${[at(k) + 8, at(k + 1) + 8, at(k + 1), at(k)].join(' ')}`)].join('\n');
    };
    const all = await Promise.all(RING.map((_, s) => readTarget(bytes(write(s)))));
    expect(all.map((s) => [s.count, s.bad])).toEqual(RING.map(() => [2 * 6 + 8 * 2, 0]));
    expect(new Set(all.map((s) => listed(s).join('\n'))).size).toBe(1);
    const look = lookStl(all[0]!, null, MAX_GRID_NODES);
    expect([look.closed, look.matched, look.min, look.max]).toEqual([true, true, [0, 0, -6], [40, 30, 0]]);
    // 위를 보는 넓이 = 40 × 30 − 16 × 18
    let up = 0;
    const t = new Float64Array(9);
    for (let i = 0; i < all[0]!.count; i++) {
      all[0]!.at(i, t);
      up += Math.max(0, ((t[3]! - t[0]!) * (t[7]! - t[1]!) - (t[4]! - t[1]!) * (t[6]! - t[0]!)) / 2);
    }
    expect(up).toBe(40 * 30 - 16 * 18);
    // 상자로 나눠 적은 STL과 같은 말
    const same = readStl(binary(boxes([[0, 0, -6, 40, 30, 0, 1], [12, 12, -6, 28, 30, 0, 0]])));
    expect(compare(NC, all[3]!, STOCK).said).toBe(compare(NC, same, STOCK).said);
  });

  it('물체(o)가 여럿이면 부품으로, 묶음(g)은 부품이 아니다. 읽지 못한 면과 자유 곡면은 수로 알린다', async () => {
    const other = boxes([[60, 0, -6, 80, 10, 0, 1]]);
    const two = (word: string): string => {
      const [a, b] = [obj(PART), obj(other, { back: true })];
      return `${word} plate\n${a}${word} small part\n${b}o empty\n`;
    };
    const [o, g] = await Promise.all(['o', 'g'].map((w) => readTarget(bytes(two(w)))));
    expect([o!.file!.parts.map((p) => [p.name, p.count]), g!.file!.parts]).toEqual([[['plate', PART.length], ['small part', other.length]], []]);
    expect([listed(onlyPart(o!, 1)), listed(g!)]).toEqual([truth(other), truth([...PART, ...other])]);
    const s = await readTarget(bytes(`${obj(PART)}f 1 2\nf 1 2 999\nf 1 2 3 999\nf 1 x 2\ncstype bspline\nsurf 0 1 0 1 1 2 3 4\nend\n`));
    const got = compare(NC, s, STOCK);
    expect(got.doubts.slice(0, 2)).toEqual(['파일에서 읽지 못한 삼각형 5개를 뺐습니다.', 'OBJ의 자유 곡면 1개는 읽지 않았습니다. 곡면을 삼각형으로 나눠 저장한 파일을 고르십시오.']);
  });
});

describe('595차: 삼각형의 차례와 좌표의 끝자리', () => {
  it('인치 프로그램과 mm 3MF, mm 프로그램과 인치 OBJ: 같은 단위의 STL과 같은 말', async () => {
    const inch = moved(PART, 1 / 16);
    const nc = NC.replace('G21', 'G20')
      .replace('D=10.', 'D=0.625')
      .replace('D=4.', 'D=0.25')
      .replace(/([XYZ])(-?[\d.]+)/g, (_, a: string, v: string) => `${a}${(Number(v) / 16).toFixed(6)}`);
    const stock = STOCK.map((v) => v / 16);
    const want = compare(nc, readStl(binary(inch)), stock, { unit: 'inch' });
    expect(want.result!.places.map((p) => p.tab ?? false)).toEqual([true, false, false, false]);
    expect(compare(nc, await readTarget(threemf(model(solid(1, moved(inch, 25.4)), item(1)))), stock).said).toBe(want.said);
    expect(compare(NC, await readTarget(bytes(obj(moved(PART, 1 / 25.4), { quads: true }))), STOCK, { unit: 'inch' }).said).toBe(compare(NC, readStl(binary(PART)), STOCK).said);
  });

  it('삼각형의 차례와 시작 꼭짓점을 바꿔 저장해도 자리 · 부피의 줄이 그대로다(한쪽 · 두 물림)', () => {
    const thin = NC.replace(/T2 M6[\s\S]*?M30/, 'M30').replace(/X45 /g, 'X45.4 ');
    const below = `${HEAD}${path(1, [[8, 15, -1], [30, 15, -1]])}M30\n%\n`;
    const drill = `${HEAD}${path(2, [[19, 15, -7], [20.6, 15, -7], [20.6, 16, -7], [19, 16, -7]])}M30\n%\n`;
    // 탭과 파먹은 주머니 · 벽에 남은 얇은 살과 파지 않은 주머니(한쪽, 두 물림) · 조금 어긋난 구멍
    const CASES: [string, Tri[], number[], Options][] = [
      [NC, PART, STOCK, { cells: 40 }],
      [thin, PART, STOCK, { cells: 30 }],
      [thin, PART, STOCK, { cells: 30, below }],
      [drill, bored(20, 15, 15, [[3, 0], [3, -6]], 24), [0, 0, -6, 40, 30, 0], { cells: 30 }],
    ];
    const off: string[] = [];
    for (const [nc, part, stock, o] of CASES) {
      const want = compare(nc, readStl(binary(part)), stock, o);
      expect(want.result!.places.length).toBeGreaterThan(2);
      const n = part.length;
      for (const step of [7, 13, 17]) {
        const mixed = part.map((_, i) => part[(i * step + 3) % n]!).map((t, i) => [...t.slice(3 * (i % 3)), ...t.slice(0, 3 * (i % 3))]);
        expect([listed(readStl(binary(mixed))), n % step > 0]).toEqual([truth(part), true]);
        const got = compare(nc, readStl(binary(mixed)), stock, o);
        if (got.said !== want.said) off.push(`${step}: ${got.said}\n≠\n${want.said}`);
      }
    }
    expect(off).toEqual([]);
  });

  it('홈의 폭이 딱 두 칸 반이어도 좌표의 끝자리 때문에 바깥 틀이 온통 남은 살이 되지 않는다', () => {
    // 긴 변 72를 18칸으로: 칸 4, 홈 10
    const at = (e: number): string => compare(NC, { ...readStl(binary(PART)), at: (i, out) => out.set(PART[i]!.map((v) => v + (v > 0 ? e : -e))) }, STOCK, { cells: 18 }).said;
    const want = at(0);
    expect(want.split('\n')[0]!.split(' ').map(Number)[3]).toBeGreaterThan(5000);
    expect([1e-12, 1e-9, -1e-12, -1e-9].filter((e) => at(e) !== want)).toEqual([]);
  });
});
