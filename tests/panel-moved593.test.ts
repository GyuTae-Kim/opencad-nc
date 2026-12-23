import { describe, expect, it } from 'vitest';
import { parseMpr, parsePgi, type MprPart } from '../src/index';
import { runAll } from '../src/compare';
import { comparePanels, type PanelFeature } from '../src/panel-compare';
import { findPanelMoved, panelLooseOf, panelStrayOf, type PanelFound, type PanelLoose, type PanelLooseRow, type PanelSpot } from '../src/panel-moved';

// 593차: 판재 가공 파일 여러 장에서 다른 판으로 옮긴 가공 — README 「다른 판으로 옮긴 가공」의 표를 손으로 답을 아는 판으로 본다

type O = Record<string, string | number>;
const macro = (head: string, o: O): string => `<${head}\n${Object.entries(o).map(([k, v]) => `${k}="${v}"`).join('\n')}\n`;
const V = (x: number, y: number, o: O = {}): string => macro('102 \\BohrVert\\', { XA: x, YA: y, TI: 13, DU: 5, ...o });
const H = (bm: 'XP' | 'XM' | 'YP' | 'YM', x: number, y: number, z = 9, o: O = {}): string => macro('103 \\BohrHoriz\\', { XA: x, YA: y, ZA: z, TI: 30, DU: 8, BM: bm, ...o });
/** 32 mm 줄 구멍 */
const col = (x: number, y: number, n: number, o: O = {}): string[] => Array.from({ length: n }, (_, i) => V(x, y + 32 * i, o));
const mpr = (ops: string[], size: [number, number, number] = [600, 400, 18], head = ''): MprPart => parseMpr(`[H\nVERSION="4.0 Alpha"\n${head}\n[001\n\n${macro('100 \\WerkStck\\', { LA: size[0], BR: size[1], DI: size[2] })}\n${ops.join('\n')}\n!\n`);

/** 짝마다의 두 파일(한쪽이 없으면 짝이 없는 파일) */
type Pair = readonly [MprPart | null, MprPart | null];
const looseOf = ([a, b]: Pair): PanelLooseRow => ({ loose: a && b ? (panelLooseOf(runAll(comparePanels(a, b)), a, b) ?? [null, null]) : [a && runAll(panelStrayOf(a)), b && runAll(panelStrayOf(b))] });
const find = (...pairs: Pair[]): [PanelFound | null, PanelLooseRow[]] => {
  const rows = pairs.map(looseOf);
  return [runAll(findPanelMoved(rows)), rows];
};
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
/** 줄의 글: 짝 번호 → 짝 번호, 종류/면 지름, 수, 옮긴 만큼, 달라진 것 */
const say = ([found, rows]: readonly [PanelFound | null, PanelLooseRow[]]): string[] => {
  if (!found) return [];
  const f = (s: 0 | 1, [r, i]: PanelSpot): PanelFeature => rows[r]!.loose[s]!.list[i]!;
  const one = (kind: string, l: PanelFound['moved'][number]): string =>
    [
      `${kind} ${l.from[0]![0]}→${l.to[0]![0]}`,
      `${f(0, l.from[0]!).kind}/${f(0, l.from[0]!).face} Ø${r3(f(0, l.from[0]!).size.diameter ?? 0)}`,
      l.from.length === l.to.length ? `${l.from.length}개` : `${l.from.length}/${l.to.length}개`,
      ...(l.move ? [`옮김 ${l.move.map(r3).join(',')}`] : []),
      ...l.changes.map((c) => `${c.name}${c.key ? `:${c.key}` : ''} ${c.from}→${c.to}`),
      ...(l.turn ? [l.turn] : []),
      ...(l.why ? [l.why] : []),
    ].join(' ');
  return [
    ...found.moved.map((l) => one('옮김', l)),
    ...found.maybe.map((l) => one('살필 것', l)),
    ...found.doubt.map((d) => `모름 ${d.from.map((x) => x[0]).join()}→${d.to.map((x) => x[0]).join()} ${d.n}개`),
    `남음 ${found.left.join()}`,
  ];
};
/** 다른 판에도 늘 있는 것: 값이 저마다 다른 구멍 하나 */
const own = (d: number): string => V(300, 200, { DU: d });

describe('다른 판으로 옮긴 가공 — 옮김', () => {
  it('좌표까지 같은 줄 구멍을 옆 판으로: 남은 줄은 그대로이고 한 줄로 적는다. 두 무리가 서로 자리를 바꾼 것도', () => {
    const [a, b] = [col(37, 64, 8), col(261, 100, 5, { DU: 8 })];
    expect(say(find([mpr([own(20), ...a, ...b]), mpr([own(20), ...b])], [mpr([own(21)]), mpr([own(21), ...a])]))).toEqual(['옮김 0→1 drillV/top Ø5 8개', '남음 0,0']);
    expect(say(find([mpr([own(20), ...a]), mpr([own(20), ...b])], [mpr([own(21), ...b]), mpr([own(21), ...a])]))).toEqual(['옮김 0→1 drillV/top Ø5 8개', '옮김 1→0 drillV/top Ø8 5개', '남음 0,0']);
  });

  it('한 장을 둘로 나눔: 오른쪽 절반의 가공은 새 판에서 모두 X 600만큼 왼쪽이고, 앞면의 구멍 하나와 오른쪽면의 구멍도 함께 간다', () => {
    const right = (x: number): string[] => [...col(900 - x, 64, 6), V(1100 - x, 100, { DU: 35 }), V(1109.5 - x, 77.5, { DU: 3, TI: 2 }), V(1109.5 - x, 122.5, { DU: 3, TI: 2 }), H('YP', 1000 - x, 0), H('XM', 1200 - x, 200)];
    const left = [...col(37, 64, 6), H('XP', 0, 200)];
    const got = find([mpr([...left, ...right(0)], [1200, 400, 18]), mpr(left)], [null, mpr(right(600))]);
    expect(say(got)).toEqual([
      '옮김 0→1 drillV/top Ø5 6개 옮김 -600,0',
      '옮김 0→1 drillV/top Ø35 1개 옮김 -600,0',
      '옮김 0→1 drillV/top Ø3 2개 옮김 -600,0',
      '옮김 0→1 drillH/front Ø8 1개 옮김 -600,0',
      // 오른쪽면 안의 자리(Y·Z)는 그대로다
      '옮김 0→1 drillH/right Ø8 1개',
      '남음 0,0',
    ]);
  });

  it('구멍 하나: 좌표까지 같고 그 값이 남는 곳이 없으면 옮김, 자리가 다르면 살필 것, 같은 값이 다른 데서도 빠졌으면 정하지 않는다', () => {
    const one = V(120, 90, { DU: 12 });
    expect(say(find([mpr([own(20), one]), mpr([own(20)])], [mpr([own(21)]), mpr([own(21), one])]))).toEqual(['옮김 0→1 drillV/top Ø12 1개', '남음 0,0']);
    expect(say(find([mpr([own(20), one]), mpr([own(20)])], [mpr([own(21)]), mpr([own(21), V(400, 90, { DU: 12 })])]))).toEqual(['살필 것 0→1 drillV/top Ø12 1개 옮김 280,0 place', '남음 1,1']);
    expect(say(find([mpr([own(20), one, V(500, 300, { DU: 12 })]), mpr([own(20)])], [mpr([own(21)]), mpr([own(21), one])]))).toEqual(['살필 것 0→1 drillV/top Ø12 1개 more', '남음 2,1']);
  });

  it('자리가 다른 무리: 줄 구멍이나 경첩 한둘은 다른 판에 새로 뚫어도 서로의 자리가 같아 살필 것, 떨어진 자리 셋이 함께 갔으면 옮김, 새 판이 통째로 그 무리면 둘로도 옮김', () => {
    const hinge = (x: number, y: number): string[] => [V(x, y, { DU: 35 }), V(x + 9.5, y - 22.5, { DU: 3 }), V(x + 9.5, y + 22.5, { DU: 3 })];
    const to = (l: string[], m: string[]): string[] => say(find([mpr([own(20), ...l]), mpr([own(20)])], [mpr([own(21)]), mpr([own(21), ...m])]));
    expect(to(col(37, 64, 8), col(101, 64, 8))).toEqual(['살필 것 0→1 drillV/top Ø5 8개 옮김 64,0 common', '남음 8,8']);
    // 앞뒤 두 줄도 어느 옆판에나 있는 꼴이고, 160 mm 간격의 다월 줄도 한 줄이다
    expect(to([...col(37, 64, 8), ...col(261, 64, 8)], [...col(69, 64, 8), ...col(293, 64, 8)])).toEqual(['살필 것 0→1 drillV/top Ø5 16개 옮김 32,0 common', '남음 16,16']);
    expect(to([40, 200, 360].map((y) => V(9, y, { DU: 8 })), [40, 200, 360].map((y) => V(309, y, { DU: 8 })))).toEqual(['살필 것 0→1 drillV/top Ø8 3개 옮김 300,0 common', '남음 3,3']);
    expect(to([...hinge(22, 100), ...hinge(22, 300)], [...hinge(22, 110), ...hinge(22, 310)])).toEqual(['살필 것 0→1 drillV/top Ø35 2개 옮김 0,10 common', '살필 것 0→1 drillV/top Ø3 4개 옮김 0,10 common', '남음 6,6']);
    expect(to([...hinge(22, 100), ...hinge(22, 300), V(400, 80)], [...hinge(22, 110), ...hinge(22, 310), V(400, 90)])).toEqual(['옮김 0→1 drillV/top Ø35 2개 옮김 0,10', '옮김 0→1 drillV/top Ø3 4개 옮김 0,10', '옮김 0→1 drillV/top Ø5 1개 옮김 0,10', '남음 0,0']);
    // 새로 생긴 판의 가공이 모두 거기서 왔으면(없어진 판의 것이 모두 거기로 갔으면) 판을 나누거나 합친 것이다
    const [part, there] = [(x: number): string[] => [...hinge(x, 100), V(x + 200, 90)], (x: number): string[] => ['Ø35 1개', 'Ø3 2개', 'Ø5 1개'].map((t) => `옮김 0→1 drillV/top ${t} 옮김 ${x},0`)];
    expect(say(find([mpr([own(20), ...part(322)]), mpr([own(20)])], [null, mpr(part(22))]))).toEqual([...there(-300), '남음 0,0']);
    expect(say(find([mpr(part(22)), null], [mpr([own(20)]), mpr([own(20), ...part(322)])]))).toEqual([...there(300), '남음 0,0']);
    expect(say(find([mpr([own(20), ...col(337, 64, 8)]), mpr([own(20)])], [null, mpr(col(37, 64, 8))])).slice(0, 1)).toEqual(['살필 것 0→1 drillV/top Ø5 8개 옮김 -300,0 common']);
  });

  it('한 폴더에서 값이 같은 줄 구멍 두 무리를 저마다 옮김: 밀면 서로도 맞지만 좌표까지 같은 판이 먼저이고, 다른 판에서 빠진 더 짧은 줄은 흐리지 않는다. 길이가 같은 줄이 빠졌으면 정하지 않는다', () => {
    const [a, b] = [col(37, 64, 8), col(261, 96, 8)];
    const to = (d: number, l: string[]): Pair => [mpr([own(d)]), mpr([own(d), ...l])];
    const from = (d: number, l: string[]): Pair => [mpr([own(d), ...l]), mpr([own(d)])];
    expect(say(find(from(20, a), to(21, a), from(22, b), to(23, b)))).toEqual(['옮김 0→1 drillV/top Ø5 8개', '옮김 2→3 drillV/top Ø5 8개', '남음 0,0']);
    expect(say(find(to(21, a), from(22, b.slice(0, 5)), from(20, a)))).toEqual(['옮김 2→0 drillV/top Ø5 8개', '남음 5,0']);
    expect(say(find(from(20, a), to(21, a), from(22, b)))).toEqual(['모름 0,2→1 16개', '남음 16,8']);
    // 그 짧은 줄이 다른 구멍들과 함께 새 판으로 갔으면 그것도 옮긴 것이다
    const part = (x: number): string[] => [...col(x + 300, 64, 5), V(x + 400, 150, { DU: 20 }), V(x + 100, 360, { DU: 25 })];
    expect(say(find(from(20, a), to(21, a), [mpr([own(22), ...part(600)], [1200, 400, 18]), mpr([own(22)])], [null, mpr([own(23), ...part(0)])]))).toEqual([
      '옮김 0→1 drillV/top Ø5 8개',
      ...['Ø5 5개', 'Ø20 1개', 'Ø25 1개'].map((t) => `옮김 2→3 drillV/top ${t} 옮김 -600,0`),
      '남음 0,1',
    ]);
    // 거리를 옮긴 무리가 먼저 보는 판에 있어도 똑같은 무리를 가져가지 않는다
    const far = [...col(37, 32, 6), ...a.map((t) => t.replace('XA="37"', 'XA="293"'))];
    expect(say(find(from(20, col(69, 64, 6)), from(22, far.slice(6)), to(21, far)))).toEqual(['옮김 1→2 drillV/top Ø5 8개', '살필 것 0→2 drillV/top Ø5 6개 옮김 -32,-32 common', '남음 6,6']);
  });

  it('값이 같은 구멍 스물 가운데 하나가 정말 빠진 것: 가운데가 비면 열아홉을 옮기고 하나를 남기고, 끝이 비면 어느 것인지 모른다고 한다', () => {
    const all = [...col(37, 32, 10), ...col(261, 32, 10)];
    const without = (k: number): Pair[] => [[mpr([own(20), ...all]), mpr([own(20)])], [mpr([own(21)]), mpr([own(21), ...all.filter((_, i) => i !== k)])]];
    expect(say(find(...without(4)))).toEqual(['옮김 0→1 drillV/top Ø5 19개', '남음 1,0']);
    // 두 줄이면 한 칸 밀었을 때 두 구멍이 어긋나 끝이라도 안다
    expect(say(find(...without(9)))).toEqual(['옮김 0→1 drillV/top Ø5 19개', '남음 1,0']);
    const row = col(37, 32, 10);
    const got = find([mpr([own(20), ...row]), mpr([own(20)])], [mpr([own(21)]), mpr([own(21), ...row.slice(0, 9)])]);
    expect(say(got)).toEqual(['살필 것 0→1 drillV/top Ø5 10/9개 slide', '남음 10,9']);
    // 받은 판에 하나가 더 생긴 것은 다르다: 어떻게 이어도 빠진 것은 모두 갔다
    expect(say(find([mpr([own(20), ...row.slice(0, 9)]), mpr([own(20)])], [mpr([own(21)]), mpr([own(21), ...row])]))).toEqual(['옮김 0→1 drillV/top Ø5 9개', '남음 0,1']);
  });

  it('인치 판과 mm 판, 두께가 다른 판(관통은 관통, 옆면은 가운데에서 잰 높이)에서도 옮김이다', () => {
    const inch = (ops: string[]): MprPart => mpr(ops, [24, 16, 0.75], 'INCH="1"');
    const cups = (k: number): string[] => [[37, 64], [101, 64], [101, 224]].map(([x, y]) => V(+(x! / k).toFixed(4), +(y! / k).toFixed(4), { DU: +(35 / k).toFixed(4), TI: +(13 / k).toFixed(4) }));
    expect(say(find([inch(cups(25.4)), inch([V(1, 1)])], [mpr([own(21)]), mpr([own(21), ...cups(1)])])).slice(0, 1)).toEqual(['옮김 0→1 drillV/top Ø35.001 3개']);
    const side = (T: number, ops: string[] = []): MprPart => mpr([own(20 + T), ...ops], [600, 400, T]);
    const set = (T: number): string[] => [V(50, 50, { DU: 6, TI: T + 2 }), V(50, 150, { DU: 6, TI: T + 2 }), V(90, 50, { DU: 6, TI: T + 2 }), H('XP', 0, 40, T / 2), H('XP', 0, 100, T / 2), H('XP', 0, 360, T / 2)];
    expect(say(find([side(18, set(18)), side(18)], [side(25), side(25, set(25))]))).toEqual(['옮김 0→1 drillV/top Ø6 3개', '옮김 0→1 drillH/left Ø8 3개 옮김 0,3.5', '남음 0,0']);
  });

  it('두 번 적힌 구멍은 근거 하나로 세고, 수가 같으면 차례대로, 다르면 정하지 못한 것이다', () => {
    const twice = (n: number): string[] => Array.from({ length: n }, () => V(120, 90, { DU: 12 }));
    const pairs = (n: number, m: number, f: (l: string[]) => string[] = (l) => l): Pair[] => [[mpr([own(20), ...twice(n)]), mpr([own(20)])], [mpr([own(21)]), mpr([own(21), ...f(twice(m))])]];
    expect(say(find(...pairs(2, 2)))).toEqual(['옮김 0→1 drillV/top Ø12 2개', '남음 0,0']);
    expect(say(find(...pairs(2, 1)))).toEqual(['모름 0→1 2개', '남음 2,1']);
    // 겹친 셋이 200 mm 옮겨져도 자리는 하나라 무리가 아니다
    expect(say(find(...pairs(3, 3, (l) => l.map((t) => t.replace('XA="120"', 'XA="320"')))))).toEqual(['남음 3,3'].slice(1));
  });
});

describe('다른 판으로 옮긴 가공 — 적힌 차례와 함께 간 무리', () => {
  const to = (l: string[], m: string[]): string[] => say(find([mpr([own(20), ...l]), mpr([own(20)])], [mpr([own(21)]), mpr([own(21), ...m])]));

  it('둘뿐인 가공이 함께 자리를 옮겼으면 새 파일에 거꾸로 적혀 있어도 같은 말을 한다', () => {
    const at = (dx: number): string[] => [V(80 + dx, 60, { DU: 12 }), V(150 + dx, 300, { DU: 12 })];
    expect(to(at(0), at(40))).toEqual(['살필 것 0→1 drillV/top Ø12 2개 옮김 40,0 place', '남음 2,2']);
    expect(to(at(0), at(40).reverse())).toEqual(to(at(0), at(40)));
  });

  it('깊이가 달라진 무리와 같은 거리만큼 간 가공 둘은 옮긴 것이다', () => {
    const at = (dx: number, t: number): string[] => [V(80 + dx, 60, { DU: 12 }), V(150 + dx, 300, { DU: 12 }), V(200 + dx, 40, { DU: 8, TI: t }), V(330 + dx, 120, { DU: 8, TI: t }), V(420 + dx, 350, { DU: 8, TI: t })];
    expect(to(at(0, 13), at(40, 10))).toEqual(['옮김 0→1 drillV/top Ø12 2개 옮김 40,0', '살필 것 0→1 drillV/top Ø8 3개 옮김 40,0 depth 13→10', '남음 3,3']);
  });

  it('윗면의 세 자리와 함께 간 앞면 구멍은 윗면 가공보다 많아도 옮긴 것이다', () => {
    const at = (dx: number): string[] => [...[60, 160, 260, 360, 460].map((x) => H('YP', x + dx, 0)), V(80 + dx, 60, { DU: 12 }), V(200 + dx, 300, { DU: 10 }), V(420 + dx, 140, { DU: 6 })];
    expect(to(at(0), at(40))).toEqual([...['drillH/front Ø8 5개', 'drillV/top Ø12 1개', 'drillV/top Ø10 1개', 'drillV/top Ø6 1개'].map((t) => `옮김 0→1 ${t} 옮김 40,0`), '남음 0,0']);
  });
});

describe('다른 판으로 옮긴 가공 — 살필 것과 말하지 않는 것', () => {
  const set = (o: O = {}): string[] => [V(100, 60, { DU: 35, ...o }), V(109.5, 37.5, o), V(109.5, 82.5, o), V(200, 60, o)];
  const to = (after: string[]): Pair[] => [[mpr([own(20), ...set()]), mpr([own(20)])], [mpr([own(21)]), mpr([own(21), ...after])]];

  it('깊이·관통·공구·켜짐·그 밖의 파일 값이 다른 무리는 다른 값과 함께 살필 것이다', () => {
    const got = (o: O): string[] => say(find(...to(set(o)))).map((t) => t.replace(/^살필 것 0→1 drillV\/top /, ''));
    expect(got({ TI: 10 })).toEqual(['Ø35 1개 depth 13→10', 'Ø5 3개 depth 13→10', '남음 4,4']);
    expect(got({ TI: 20 })).toEqual(['Ø35 1개 depth 13→20', 'Ø5 3개 depth 13→20', '남음 4,4']);
    expect(got({ TNO: 142 })).toEqual(['Ø35 1개 tool →T142', 'Ø5 3개 tool →T142', '남음 4,4']);
    expect(got({ EN: 0 })).toEqual(['Ø35 1개 on true→false', 'Ø5 3개 on true→false', '남음 4,4']);
    expect(got({ F_: 2 })).toEqual(['Ø35 1개 file:F_ →2', 'Ø5 3개 file:F_ →2', '남음 4,4']);
  });

  it('지름·면·모양이 다르면 잇지 않는다', () => {
    expect(say(find(...to(set({ DU: 6 }))))).toEqual([]);
    const right = [H('XP', 0, 40), H('XP', 0, 100), H('XP', 0, 360)];
    expect(say(find([mpr([own(20), ...right]), mpr([own(20)])], [mpr([own(21)]), mpr([own(21), ...right.map((t) => t.replace('XA="0"', 'XA="600"').replace('"XP"', '"XM"'))])]))).toEqual([]);
  });

  it('왼쪽 판과 오른쪽 판의 거울상, 90° · 180° 돈 무리는 옮겼다고 하지 않는다', () => {
    const at = (f: (x: number, y: number) => [number, number]): string[] => [[100, 60, 35], [109.5, 37.5, 5], [109.5, 82.5, 5], [200, 60, 5], [260, 90, 5]].map(([x, y, d]) => V(...f(x!, y!), { DU: d! }));
    const turned = (f: (x: number, y: number) => [number, number]): string[] => [...new Set(say(find([mpr([own(20), ...at((x, y) => [x, y])]), mpr([own(20)])], [mpr([own(21)]), mpr([own(21), ...at(f)])])).map((t) => t.replace(/^(살필 것|옮김) .* /, '$1 ')))];
    expect(turned((x, y) => [600 - x, y])).toEqual(['살필 것 mirror', '남음 5,5']);
    expect(turned((x, y) => [600 - x, 400 - y])).toEqual(['살필 것 half', '남음 5,5']);
    expect(turned((x, y) => [y, 400 - x])).toEqual(['살필 것 quarter', '남음 5,5']);
  });

  it('어느 판에나 있는 줄 구멍: 두 판에 똑같이 더해졌으면 고르지 않고 모두 적는다. 두 판에서 똑같이 빠졌어도', () => {
    const row = col(37, 64, 6);
    const p = (d: number, ops: string[] = []): MprPart => mpr([own(d), ...ops]);
    expect(say(find([p(20, row), p(20)], [p(21), p(21, row)], [p(22), p(22, row)]))).toEqual(['모름 0→1,2 6개', '남음 6,12']);
    expect(say(find([p(20, row), p(20)], [p(21, row), p(21)], [p(22), p(22, row)]))).toEqual(['모름 0,1→2 12개', '남음 12,6']);
  });

  it('정말 빠졌거나 새로 생긴 것만 있으면 아무 말도 하지 않는다. 같은 판 안에서 옮긴 것도', () => {
    expect(say(find([mpr([own(20), V(80, 80)]), mpr([own(20)])], [mpr([own(21)]), mpr([own(21), V(400, 300, { DU: 7 })])]))).toEqual([]);
    expect(say(find([mpr([own(20), ...col(37, 64, 5)]), mpr([own(20), ...col(400, 64, 5)])], [mpr([own(21)]), mpr([own(21)])]))).toEqual([]);
  });

  it('사용자가 짝을 끊은 두 파일끼리는 잇지 않고, MPR과 PGI는 좌표를 재는 쪽이 다를 수 있어 잇지 않는다', () => {
    const row = col(37, 64, 6);
    const rows = ([[mpr(row), null], [null, mpr(row)]] as Pair[]).map(looseOf);
    expect(say([runAll(findPanelMoved(rows)), rows])).toEqual(['옮김 0→1 drillV/top Ø5 6개', '남음 0,0']);
    expect(runAll(findPanelMoved([{ ...rows[0]!, not: new Set([1]) }, rows[1]!]))).toBeNull();
    const pgi = parsePgi(`<pgi><panel length="600" width="400" thickness="18">\n${Array.from({ length: 6 }, (_, i) => `<hole x="37" y="${64 + 32 * i}" z="0" diameter="5" depth="13" direction="z-"/>`).join('\n')}\n</panel></pgi>`);
    expect(runAll(panelStrayOf(pgi))!.n).toBe(6);
    expect(say(find([mpr(row), null], [null, pgi]))).toEqual([]);
  });

  it('짝 안에서 옮긴 것으로 이은 자리로도 갔을 수 있으면 다른 판으로 옮겼다고 하지 않는다', () => {
    // 1번 판의 줄이 X 261 → 37로 옮겨진 것으로 보이지만, 0번 판의 X 37 줄이 간 것일 수도 있다
    const got = find([mpr([own(20), ...col(37, 64, 6)]), mpr([own(20)])], [mpr([own(21), ...col(261, 64, 6)]), mpr([own(21), ...col(37, 64, 6)])], [mpr([own(22)]), mpr([own(22), ...col(137, 64, 6)])]);
    expect(say(got)).toEqual(['모름 0,1→1,2 6개', '남음 6,6']);
  });

  it('맞댈 것이 아주 많은 값은 좌표까지 같은 것만 보고, 그것도 옮겼다고 하지 않는다', () => {
    const base = runAll(panelStrayOf(mpr([V(0, 0)])))!;
    const many = (dx: number): PanelLoose => {
      const list = Array.from({ length: 1500 }, (_, i): PanelFeature => ({ ...base.list[0]!, at: [(i % 50) * 7 + dx, Math.floor(i / 50) * 11, 0] }));
      return { ...base, n: list.length, list, extra: list.map(() => new Map()) };
    };
    const rows = (dx: number): PanelLooseRow[] => [{ loose: [many(0), null] }, { loose: [null, many(dx)] }];
    expect(say([runAll(findPanelMoved(rows(0))), rows(0)])).toEqual(['살필 것 0→1 drillV/top Ø5 1500개 more', '남음 1500,1500']);
    expect(runAll(findPanelMoved(rows(3)))).toBeNull();
  });
});

describe('다른 판으로 옮긴 가공 — 만든 쪽의 기록과 견주기', () => {
  it('무리를 옮기고 몇 개를 정말 뺀 판 스물네 묶음: 정말 뺀 것을 옮겼다고 하지 않는다', () => {
    let seed = 1;
    const roll = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const int = (n: number): number => Math.floor(roll() * n);
    interface Hole { x: number; y: number; d: number; id: number }
    let id = 0;
    const wrong: string[] = [];
    let [sure, gone, told] = [0, 0, 0];
    for (let no = 1; no <= 24; no++) {
      seed = no * 7919;
      const n = 2 + (no % 3);
      const before = Array.from({ length: n }, (_, r): Hole[] => [
        ...(r ? [[69, 101][int(2)]!] : [37, 357]).flatMap((x) => Array.from({ length: 4 + int(5) }, (_, i) => ({ x, y: 64 + 32 * i, d: 5, id: id++ }))),
        ...Array.from({ length: 6 }, () => ({ x: 20 + int(560), y: 20 + int(340), d: [4, 5, 6, 8][int(4)]!, id: id++ })),
      ]);
      const after = before.map((): Hole[] => []);
      // 첫 판의 줄 하나(좌표 그대로)나 오른쪽 절반(조금 옮겨서)을 다른 판으로 보내고, 스물에 하나는 정말 뺀다. 가끔 새 구멍도
      before.forEach((list, r) => {
        const half = no % 2 === 0;
        const [to, dx, dy] = [(r + 1 + int(n - 1)) % n, half ? [-32, 40.5, -7][int(3)]! : 0, half ? [0, 32, 9][int(3)]! : 0];
        for (const h of list) {
          if (roll() < 0.05) gone++;
          else if (!r && (half ? h.x > 250 : h.x === 37)) after[to]!.push({ ...h, x: h.x + dx, y: h.y + dy });
          else after[r]!.push(h);
        }
        if (roll() < 0.3) after[r]!.push({ x: 37, y: 64 + 32 * int(9), d: 5, id: id++ });
      });
      const [found, rows] = find(...before.map((l, r): Pair => [mpr(l.map((h) => V(h.x, h.y, { DU: h.d }))), mpr(after[r]!.map((h) => V(h.x, h.y, { DU: h.d })))]));
      const at = (side: Hole[][], s: 0 | 1, [r, i]: PanelSpot): Hole => {
        const f = rows[r]!.loose[s]!.list[i]!;
        return side[r]!.find((h) => h.x === f.at[0] && h.y === f.at[1] && h.d === f.size.diameter)!;
      };
      told += (found?.maybe.length ?? 0) + (found?.doubt.length ?? 0);
      for (const l of found?.moved ?? [])
        l.from.forEach((p, k) => {
          sure++;
          const [x, y] = [at(before, 0, p), at(after, 1, l.to[k]!)];
          if (x.id !== y.id) wrong.push(`#${no} ${p[0]}:(${x.x}, ${x.y}) → ${l.to[k]![0]}:(${y.x}, ${y.y})`);
        });
    }
    expect(wrong).toEqual([]);
    expect([sure > 60, gone > 20, told > 5]).toEqual([true, true, true]);
  });
});
