/**
 * 595차: 목표 모양을 3MF로 읽기(src/sim/threemf.ts). 답은 손으로 적은 상자의 삼각형과, 그것을 STL로 적어 견준 말이다.
 * 파일은 tests/mesh-files.ts가 zlib과 글로 따로 적는다. OBJ와 삼각형의 차례는 tests/obj595.test.ts
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_GRID_NODES } from '../src/sim/grid';
import { lookStl, readStl, type TargetUnit } from '../src/sim/target';
import { onlyPart, readTarget } from '../src/sim/target-read';
import { NC, PART, STOCK, compare, listed, truth } from './goal-run';
import { CORE, bytes, item, model, rels, solid, threemf, zip, type Packed } from './mesh-files';
import { binary, boxes, moved, type Tri } from './stl-parts';

const move = (t: readonly Tri[], f: (p: number[]) => number[], back = false): Tri[] =>
  t.map((q) => {
    const [a, b, c] = [0, 3, 6].map((k) => f(q.slice(k, k + 3))) as [number[], number[], number[]];
    return back ? [...a, ...c, ...b] : [...a, ...b, ...c];
  });
const group = (id: number, kids: string, attrs = ''): string => `<object id="${id}"${attrs}><components>${kids}</components></object>`;
const kid = (id: number, m = '', more = ''): string => `<component objectid="${id}"${m && ` transform="${m}"`}${more}/>`;
/** 놓인 자리 (x, y, z) = (−y′, x′, z′): 행 벡터에 곱하는 꼴이라 셋째부터가 y′의 몫이다 */
const TURN = '0 1 0 -1 0 0 0 0 1 0 0 0';
const unturn = ([x, y, z]: number[]): number[] => [y!, -x!, z!];

afterEach(() => vi.unstubAllGlobals());

describe('595차: 3MF', () => {
  const HOW: Partial<Packed>[] = [{}, { store: true }, { later: true }, { wide: true }, { store: true, later: true, wide: true }];
  /** 이름, 파일, 그 단위 */
  const FILES: [string, ArrayBuffer, TargetUnit][] = [
    ...(['millimeter', 'inch', 'centimeter', 'meter', 'micron', 'foot'] as const).map((name, k): [string, ArrayBuffer, TargetUnit] => [
      `단위 ${name}`,
      threemf(model(solid(1, moved(PART, 1 / [1, 25.4, 10, 1000, 0.001, 304.8][k]!)), item(1), `unit="${name}"`), HOW[k % 5]),
      (['mm', 'inch', 'cm', 'm', 'micron', 'ft'] as const)[k]!,
    ]),
    ['단위를 적지 않으면 mm', threemf(model(solid(1, PART), item(1), '')), 'mm'],
    ['옮김', threemf(model(solid(1, moved(PART, 1, [-5, 7, -3])), item(1, '1 0 0 0 1 0 0 0 1 5 -7 3')), HOW[1]), 'mm'],
    ['돌림', threemf(model(solid(1, move(PART, unturn)), item(1, TURN)), HOW[2]), 'mm'],
    ['뒤집음', threemf(model(solid(1, move(PART, ([x, y, z]) => [-x!, y!, z!], true)), item(1, '-1 0 0 0 1 0 0 0 1 0 0 0')), HOW[3]), 'mm'],
    ['크기', threemf(model(solid(1, moved(PART, 0.5)), item(1, '2 0 0 0 2 0 0 0 2 0 0 0')), HOW[4]), 'mm'],
    // 안쪽(10 옮김)을 먼저, 바깥(돌림)을 나중에
    ['구성 요소 두 겹', threemf(model(solid(1, move(PART, (p) => { const [x, y, z] = unturn(p); return [x! - 10, y!, z!]; })) + group(2, kid(1, '1 0 0 0 1 0 0 0 1 10 0 0')) + group(3, kid(2, TURN)), item(3))), 'mm'],
    [
      '다른 파일에 든 물체(그 파일은 인치)',
      threemf(model('', item(7, '', ' p:path="/3D/part.model"'), 'unit="millimeter" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"'), {}, [{ name: '3D/part.model', data: model(solid(7, moved(PART, 1 / 25.4)), '', 'unit="inch"') }]),
      'mm',
    ],
    ['관계 파일이 없고 모델이 하나', zip([{ name: 'a/b.model', data: model(solid(1, PART), item(1)) }], { wide: true, note: 'PK' }), 'mm'],
    [
      '앞말 · 홑따옴표 · 주석 · 확장의 vertex',
      threemf(
        `<!DOCTYPE m [<!ELEMENT a (b)>]><c:model unit='millimeter' xmlns:c='${CORE}' xmlns:s='http://a.test/s'><c:resources><!-- <c:object id="1"> -->${solid(1, PART).replace(/<(\/?)/g, '<$1c:').replace('<c:triangles>', '<![CDATA[<c:vertex x="9">]]><s:vertex x="1" y="1" z="1"/><vertex x="1" y="1" z="1"/><c:triangles>')}</c:resources><c:build><c:item objectid='1' /></c:build></c:model>`,
      ),
      'mm',
    ],
    ['UTF-16', threemf('', { data: new Uint8Array(Uint16Array.from(`\ufeff${model(solid(1, PART), item(1))}`, (c) => c.charCodeAt(0)).buffer) }), 'mm'],
  ];

  it('단위 여섯 · 변환 · 구성 요소 · 꾸러미의 꼴마다 STL로 적은 것과 삼각형도 견준 말도 같다', async () => {
    const MM = { mm: 1, inch: 25.4, cm: 10, m: 1000, micron: 0.001, ft: 304.8 };
    const want = truth(PART);
    const same = compare(NC, readStl(binary(PART)), STOCK);
    // 탭 하나(폭 4, 두께 2, 홈의 폭 10)와 파먹은 주머니(12 × 8 × 1), 떨어지지 않은 틀
    // 주머니의 네 귀퉁이에는 날의 둥근 몫 (4 − π) × 3씩, 벽의 두 곳에는 두 길 사이의 물결 0.52씩 남는다
    const all = same.result!.places.map((p) => [p.tab ?? false, p.more, p.volume]);
    expect(all).toEqual([[true, true, expect.closeTo(124, -1)], [false, false, expect.closeTo(12 * 8 - 4 * (4 - Math.PI), 0)], [false, true, expect.any(Number)], [false, true, expect.any(Number)]]);
    expect((all[2]![2] as number) + (all[3]![2] as number)).toBeCloseTo(4 * (4 - Math.PI) * 3 + 2 * 0.52, 0);
    expect(same.result!.held).toBeGreaterThan(5000);
    const off: string[] = [];
    for (const [name, data, unit] of FILES) {
      const stl = await readTarget(data);
      if (stl.file!.unit !== unit || stl.file!.lost || stl.file!.unread.length) off.push(`${name}: ${JSON.stringify(stl.file)}`);
      if (listed(stl, MM[unit]).join('\n') !== want.join('\n')) off.push(`${name}: 삼각형`);
      const got = compare(NC, stl, STOCK, { unit });
      if (got.said !== same.said || got.doubts.length) off.push(`${name}: ${got.said} ${got.doubts}`);
    }
    expect(off).toEqual([]);
    expect(FILES).toHaveLength(16);
  });

  it('놓인 부품이 여럿이면 모두를 놓인 자리 그대로, 하나만 고를 수 있다. 지지대는 빼고 놓지 않은 물체는 쓰지 않는다', async () => {
    const other = boxes([[60, 0, -6, 80, 10, 0, 1]]);
    const body = solid(1, PART, 'name="Plate &amp; &quot;A&quot;"') + solid(2, moved(other, 1, [-60, 0, 0]), 'type="surface"') + solid(3, PART) + solid(4, PART, 'type="support"') + solid(6, PART, 'type="other"') + group(5, kid(1) + kid(2, '1 0 0 0 1 0 0 0 1 60 0 0') + kid(4) + kid(6), ' name="set"');
    const two = await readTarget(threemf(model(body, item(1) + item(2, '1 0 0 0 1 0 0 0 1 60 0 0', ' partnumber="P-2"') + item(4) + item(6))));
    const inside = await readTarget(threemf(model(body, item(5))));
    expect([two, inside].map((s) => [s.file!.parts.map((p) => [p.name, p.count]), s.file!.spare])).toEqual([
      [[['Plate & "A"', PART.length], ['P-2', other.length]], 2],
      [[['Plate & "A"', PART.length], ['', other.length]], 2],
    ]);
    for (const s of [two, inside]) {
      expect(listed(s)).toEqual(truth([...PART, ...other]));
      expect([listed(onlyPart(s, 0)), listed(onlyPart(s, 1)), onlyPart(s, -1)]).toEqual([truth(PART), truth(other), s]);
    }
    const got = compare(NC, onlyPart(two, 0), STOCK, { unit: 'cm' });
    expect(got.notes).toEqual(['3MF에서 부품이 아닌 물체(지지대 등) 2개는 뺐습니다.', '3MF에 적힌 단위(mm) 대신 고른 단위(cm)로 견줬습니다.']);
    // 같은 물체를 두 번 놓으면 부품도 둘
    const twice = await readTarget(threemf(model(body, item(3) + item(3, '1 0 0 0 1 0 0 0 1 100 0 0'))));
    expect([twice.file!.parts.map((p) => p.count), listed(onlyPart(twice, 1))]).toEqual([[PART.length, PART.length], truth(moved(PART, 1, [100, 0, 0]))]);
    // 부품이 하나면 고를 것이 없다
    expect((await readTarget(threemf(model(body, item(1))))).file!.parts).toEqual([]);
  });

  it('없는 물체 · 저를 품은 물체 · 읽지 못한 변환 · 읽지 않는 확장은 빼고 알린다', async () => {
    const attrs = 'unit="millimeter" xmlns:b="http://schemas.microsoft.com/3dmanufacturing/beamlattice/2017/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p b"';
    const s = await readTarget(threemf(model(solid(1, PART) + group(2, kid(2) + kid(1)), item(2) + item(9) + item(1, '1 0 0 0 1 0 0 0 1 5'), attrs)));
    expect([listed(s), s.file!.lost, s.file!.unread]).toEqual([truth(PART), 3, ['beamlattice']]);
    const got = compare(NC, s, STOCK);
    expect(got.doubts).toEqual(['3MF가 가리키는 물체 3개를 읽지 못해 뺐습니다.', '3MF에 이 앱이 읽지 않는 확장이 쓰여, 그 확장으로 적은 모양은 빠졌습니다: beamlattice']);
  });

  it('그물도 구성 요소도 없는 물체(꼭 필요하다고 적지 않은 확장의 모양)도 빠졌다고 알린다', async () => {
    const cut = '<object id="2" xmlns:x="http://a.test/shape"><x:shape objectid="1"/></object>';
    const s = await readTarget(threemf(model(solid(1, PART) + cut, item(1) + item(2))));
    expect([listed(s), s.file!.lost]).toEqual([truth(PART), 1]);
    expect(compare(NC, s, STOCK).doubts).toEqual(['3MF가 가리키는 물체 1개를 읽지 못해 뺐습니다.']);
  });

  it('깨진 파일은 무엇이 잘못됐는지 말한다', async () => {
    const good = model(solid(1, PART), item(1));
    const CUT = '3MF 파일이 끝맺지 않았습니다. 다시 저장하거나 다시 받으십시오';
    const BROKEN = '3MF 파일 안의 모델이 망가졌습니다. 다시 저장하십시오';
    const LOCKED = '3MF 파일이 암호로 잠겨 있습니다. 암호 없이 저장한 파일을 고르십시오';
    const NONE = '압축 파일 안에 3MF 모델이 없습니다';
    const WHAT = 'STL·3MF·OBJ 파일이 아니거나 삼각형이 없습니다';
    const scratched = new Uint8Array(threemf(good));
    const middle = scratched.length >> 1;
    scratched.fill(0xff, middle, middle + 40);
    const BAD: [ArrayBuffer, string][] = [
      [threemf(good).slice(0, -30), CUT],
      [threemf(good).slice(0, 300), CUT],
      [threemf(good, { lie: { flags: 1 } }), LOCKED],
      [threemf(good, { lie: { method: 99 } }), LOCKED],
      [threemf(good, { lie: { method: 12 } }), '3MF 파일이 이 앱에서 풀 수 없는 방식으로 압축돼 있습니다'],
      [scratched.buffer, BROKEN],
      [threemf(good, { lie: { crc: 1 } }), BROKEN],
      [threemf(good, { lie: { full: good.length + 1 } }), BROKEN],
      [threemf(good, { lie: { full: good.length - 1 } }), BROKEN],
      [threemf(good, { lie: { full: 2 ** 31 } }), BROKEN],
      [threemf(good, { store: true, lie: { full: 9 } }), BROKEN],
      [threemf(good.slice(0, -20)), BROKEN],
      [threemf(good.replace('</mesh>', '</mush>')), BROKEN],
      [threemf(good.replace('id="1"', 'id=1')), BROKEN],
      [threemf(model(solid(1, PART), item(8))), BROKEN],
      [threemf(model(solid(1, PART), '')), '3MF 파일에 놓인 부품이 없습니다'],
      [threemf(model('<object id="1"/>', item(1), 'xmlns:v="http://schemas.microsoft.com/3dmanufacturing/volumetric/2022/01" requiredextensions="v"')), '3MF 파일의 모양이 이 앱이 읽지 않는 확장으로만 적혀 있습니다. STL로 저장한 파일을 고르십시오'],
      [zip([{ name: 'word/document.xml', data: '<w/>' }]), NONE],
      [zip([rels('/none.model'), { name: 'a.model', data: good }, { name: 'b.model', data: good }]), NONE],
      [zip([rels(), { name: '3D/3dmodel.model', data: '<html></html>' }]), NONE],
      [zip([]), NONE],
      [bytes('v 0 0 0\nv 1 0 0\nv 1 1 0\n'), 'OBJ 파일에 면이 없습니다'],
      [bytes('G21 G90\nG1 X10 Y10\n'), WHAT],
      [bytes(''), WHAT],
      [bytes('f 1 2 3\n'), WHAT],
    ];
    const said = await Promise.all(BAD.map(async ([data]) => readTarget(data).then((s) => (lookStl(s, null, MAX_GRID_NODES), '읽음')).catch((e: Error) => e.message)));
    expect(said).toEqual(BAD.map(([, why]) => why));
  });

  it('풀 길이 없는 브라우저에서는 압축한 3MF만 까닭을 말하고, 저장만 한 3MF는 연다', async () => {
    vi.stubGlobal('DecompressionStream', undefined);
    const good = model(solid(1, PART), item(1));
    await expect(readTarget(threemf(good))).rejects.toThrow('이 브라우저는 압축한 3MF를 풀 수 없습니다. STL로 저장하거나 브라우저를 최신판으로 올리십시오');
    expect(listed(await readTarget(zip([{ name: '3D/a.model', data: good, store: true }])))).toEqual(truth(PART));
  });
});
