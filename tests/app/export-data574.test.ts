// @vitest-environment jsdom
/**
 * 574차: 표 CSV와 깎은 모양 STL(app/export-data.ts). 답은 손으로 적은 작은 프로그램의 것이고, STL은 다시 읽어
 * 닫힌 입체인지(모든 방향 있는 모서리에 반대 모서리가 같은 수), 부피가 높이 지도를 적분한 값과 같은지 본다.
 */
import type { Mesh3d } from 'opencad-viewer3d';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ framed: false, exports: [] as string[] }));
vi.mock('opencad-site-kit/embed/app', async (importOriginal) => ({ ...(await importOriginal<object>()), isFramed: () => env.framed }));
vi.mock('opencad-site-kit/analytics', async (importOriginal) => ({ ...(await importOriginal<object>()), trackExport: (f: string) => void env.exports.push(f) }));

import { saveStock, saveTable, setCsv, stockStl, tableCsv, wholeStl } from '../../src/app/export-data';
import type { NcDoc } from '../../src/app/doc';
import { setLengthUnits } from '../../src/app/format';
import { parseForView } from '../../src/app/payload';
import { SimEngine } from '../../src/sim/engine';
import { HeightGrid, gridFor, type GridSpec } from '../../src/sim/grid';
import { buildWalls, fanIndices, gridIndices, gridOrigin, takeDirtyTiles } from '../../src/sim/mesh';
import { readStl as readTarget } from '../../src/sim/target';
import { prepareTool, type SimTool } from '../../src/sim/tool';
import { parseGcode } from '../../src/gcode';

const doc = (name: string, text: string, opts = {}): NcDoc => ({ name, job: null, ...parseForView(name, new TextEncoder().encode(text), opts) }) as unknown as NcDoc;
const rows = (csv: string): string[] => csv.slice(1).split('\r\n').slice(0, -1);

const MILL = `%
O1 (TEST)
G21 G90 G17 G54
T1 M6 (T1 D=10. FLAT END MILL)
S1000 M3
G0 X0 Y0 Z5.
G1 Z-2. F100
X100. F500
G0 Z5.
T2 M6 (T2 D=8.5 =1+1 "DRILL")
G0 X10. Y20.
G81 X10. Y20. Z-12. R2. F100
X40.
G80
M30
`;

describe('표 CSV', () => {
  it('공구 표: 화면의 값·단위 그대로, BOM·CRLF·큰따옴표, 시간은 화면 글과 초', () => {
    const csv = tableCsv(doc('a.nc', MILL), 'tools', 'ko');
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.endsWith('\r\n')).toBe(true);
    const [head, a, b] = rows(csv);
    expect(head).toBe('"번호","이름","지름","반지름","Z 최저","시간","시간(초)","이송 길이","단위"');
    const cells = a!.split(',');
    expect([cells[0], cells[2], cells[3], cells[4], cells[7], cells[8]]).toEqual(['"T1"', '10', '5', '-2', '107', '"mm"']);
    // 이송 7 mm를 F100, 100 mm를 F500으로 = 16.2초 + 급속
    expect(Number(cells[6])).toBeGreaterThan(16.1);
    expect(b).toMatch(/^"T2",".+",8\.5,4\.25,-12,/);
    expect(rows(csv)).toHaveLength(3);
  });

  it('수식으로 읽힐 글머리(=·+·-·@·전각·탭)는 앞에 작은따옴표, 글 안의 큰따옴표는 두 번 — 음수 칸은 그대로 수', () => {
    const d = doc('a.nc', MILL);
    const names = ['=HYPERLINK("http://a.test")', '+1', '-1', '@x', ' =1', '\t1', '＝1', 'D10 "R1"', '1=1'];
    d.nc!.tools = names.map((name, k) => ({ ...d.nc!.tools[0]!, number: k + 1, name }));
    expect(rows(tableCsv(d, 'tools', 'ko')).slice(1).map((r) => /^"T\d+",("(?:[^"]|"")*"),10,5,-2,/.exec(r)?.[1])).toEqual([
      '"\'=HYPERLINK(""http://a.test"")"', '"\'+1"', '"\'-1"', '"\'@x"', '"\' =1"', '"\'\t1"', '"\'＝1"', '"D10 ""R1"""', '"1=1"',
    ]);
  });

  it('소수점이 쉼표인 화면 언어(독일어)는 칸을 ;로 나누고 소수점도 쉼표, 천 단위는 나누지 않는다. 이름만 있는 공구는 번호 칸을 비운다', () => {
    const d = doc('a.nc', MILL);
    d.nc!.tools = [{ ...d.nc!.tools[0]!, number: 100000, name: 'FR', diameter: 12.345, feedLength: 12345.67 }];
    expect(rows(tableCsv(d, 'tools', 'de'))[1]).toMatch(/^;"FR";12,345;6,173;-2;"[\d:.]+";[\d,]+;12345,7;"mm"$/);
    expect(rows(tableCsv(d, 'tools', 'ko'))[1]).toMatch(/^,"FR",12\.345,6\.173,-2,"[\d:.]+",[\d.]+,12345\.7,"mm"$/);
  });

  it('581차 여러 파일을 견준 결과: 상태·차이 수·까닭, 이름은 글 그대로(수식 글머리만 막음), 짝이 없는 파일은 뒤에', () => {
    const f = (...names: string[]): { name: string; arrayBuffer: () => Promise<ArrayBuffer> }[] => names.map((name) => ({ name, arrayBuffer: async () => new ArrayBuffer(0) }));
    const set = {
      rows: [
        { a: f('=1.nc', 's1.nc', 's2.nc'), b: f('=1.NC', 's2.nc', 's3.nc'), text: ['차이 1,234곳'], count: 1234 },
        { a: f('b "2".nc'), b: f('b "2".nc'), text: null, count: 0 },
        { a: f('c.nc'), b: f('c.nc'), text: ['읽지 못함: ', { file: 'x;y' }], count: 0, failed: true },
        // 583차: 폴더째면 상대 경로, 이름이 바뀐 짝은 「바뀐 뒤 이름」
        { a: [{ ...f('d.nc')[0]!, path: 'P1/d.nc' }, { ...f('s.nc')[0]!, path: 'P1/s.nc' }], b: [{ ...f('d.nc')[0]!, path: '=P2/d.nc' }], text: null, count: 0 },
      ],
      only: [['old.nc'], ['new.nc', '-1.nc']] as [string[], string[]],
    };
    expect(rows(setCsv(set, 'ko'))).toEqual([
      '"이름","바뀐 뒤 이름","상태","차이 수","내용","함께 읽은 파일"',
      '"\'=1.nc",,"다름",1234,"차이 1,234곳","s1.nc, s2.nc, s3.nc"',
      '"b ""2"".nc",,"같음",0,,',
      '"c.nc",,"견주지 못함",,"읽지 못함: x;y",',
      '"P1/d.nc","\'=P2/d.nc","같음",0,,"P1/s.nc"',
      '"old.nc",,"바꾸기 전에만",,,',
      '"new.nc",,"바뀐 뒤에만",,,',
      '"\'-1.nc",,"바뀐 뒤에만",,,',
    ]);
    expect(rows(setCsv(set, 'de'))[2]).toBe('"b ""2"".nc";;"같음";0;;');
  });

  it('구멍 표(G-code): 자리마다 한 줄 — 공구 지름, R 점부터의 깊이, 같은 구멍 수, 위·바닥 자리와 줄', () => {
    const r = rows(tableCsv(doc('a.nc', MILL), 'holes', 'ko'));
    expect(r[0]).toBe('"번호","공구","이름","지름","깊이(R 점부터)","같은 구멍 수","X","Y","Z(R 점)","바닥 X","바닥 Y","바닥 Z","줄","단위"');
    expect(r.slice(1).map((x) => x.replace(/"T2","(?:[^"]|"")*"/, 'T2'))).toEqual(['1,T2,8.5,14,2,10,20,2,10,20,-12,12,"mm"', '2,T2,8.5,14,2,40,20,2,40,20,-12,13,"mm"']);
    // 구멍이 없는 프로그램은 자료도 없다(버튼을 두지 않음)
    expect(doc('b.nc', 'G21 G90\nG1 X10 F100\n').nc!.holes).toBeUndefined();
  });

  it('인치 문서는 넷째 자리와 단위 in', () => {
    setLengthUnits('inch');
    try {
      const r = rows(tableCsv(doc('i.nc', 'G20 G90\nT1 M6 (T1 D=.1251 DRILL)\nS1000 M3\nG0 X0 Y0 Z1.\nG81 X1.23456 Y0 Z-.5 R.1 F5.\nG80\nM30\n'), 'holes', 'ko'));
      expect(r[1]).toContain(',1,1.2346,0,0.1,1.2346,0,-0.5,5,"in"');
    } finally {
      setLengthUnits('mm');
    }
  });

  const MPR = `[H
VERSION="4.0 Alpha"
_BSX=600
_BSY=400
_BSZ=18
[001
<100 \\WerkStck\\
LA="600"
BR="400"
DI="18"
<102 \\BohrVert\\
XA="50"
YA="60"
BM="LS"
TI="13"
DU="8"
AN="3"
AB="32"
WI="0"
<102 \\BohrVert\\
XA="300"
YA="200"
BM="LS"
TI="13"
DU="8"
AN="1"
<102 \\BohrVert\\
XA="500"
YA="200"
BM="LS"
TI="20"
DU="5"
AN="1"
<103 \\BohrHoriz\\
XA="0"
YA="100"
ZA="9"
BM="XP"
TI="30"
DU="8"
AN="1"
!
`;

  it('가공 표·구멍 표(판재): 면·종류·지름·깊이·관통·개수, 구멍은 들어가는 자리마다', () => {
    const d = doc('p.mpr', MPR);
    const ops = rows(tableCsv(d, 'operations', 'ko'));
    expect(ops[0]).toBe('"번호","가공","면","종류","지름","깊이","관통","길이","폭","두께","개수","공구","상태","줄","단위"');
    // 줄은 가공 머리(`<102`)의 줄
    expect(ops.slice(1).map((x) => x.replace(/^(\d+),"[^"]*"/, '$1'))).toEqual([
      '1,"윗면","수직 구멍",8,13,,,,,3,,"켜짐",11,"mm"',
      '2,"윗면","수직 구멍",8,13,,,,,1,,"켜짐",20,"mm"',
      '3,"윗면","수직 구멍",5,20,"관통",,,,1,,"켜짐",27,"mm"',
      '4,"왼쪽면","수평 구멍",8,30,,,,,1,,"켜짐",34,"mm"',
    ]);
    const holes = rows(tableCsv(d, 'holes', 'ko'));
    expect(holes[0]).toBe('"번호","가공","면","지름","깊이","관통","같은 구멍 수","X","Y","Z","줄","단위"');
    expect(holes.slice(1)).toEqual([
      '1,1,"윗면",8,13,,4,50,60,18,11,"mm"',
      '2,1,"윗면",8,13,,4,82,60,18,11,"mm"',
      '3,1,"윗면",8,13,,4,114,60,18,11,"mm"',
      '4,2,"윗면",8,13,,4,300,200,18,20,"mm"',
      '5,3,"윗면",5,20,"관통",1,500,200,18,27,"mm"',
      '6,4,"왼쪽면",8,30,,1,0,100,9,34,"mm"',
    ]);
  });

  it('여러 파일 작업의 줄은 「파일 · 그 파일 안 줄」', () => {
    const d = doc('a.nc', MILL);
    (d as { job: unknown }).job = { files: ['main.nc', 'O2.nc'], starts: [0, 11] };
    expect(rows(tableCsv(d, 'holes', 'ko')).slice(1).map((r) => r.split(',').at(-2))).toEqual(['"O2.nc · 0"', '"O2.nc · 1"']);
  });
});

// ───────────────────────── STL ─────────────────────────

/** 화면(sim.ts mesh)과 같은 꼴의 그물로 */
function cut(program: string, spec: GridSpec, tool: SimTool): { grid: HeightGrid; tiles: Mesh3d[]; walls: Mesh3d } {
  const p = parseGcode(`G21 G17 G90 G54\n${program}`, { initialPosition: [spec.x0, spec.y0, spec.top + 50] });
  const m = p.moves;
  const grid = new HeightGrid(spec);
  const prepared = prepareTool(tool);
  new SimEngine({ count: m.count, kind: m.kind, points: m.points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: p.arcs.center, arcPlane: p.arcs.plane, arcSweep: p.arcs.sweep }, grid, () => prepared).advance({ move: m.count, frac: 0 });
  const origin = gridOrigin(grid);
  const mesh = (positions: Float32Array, indices: Uint32Array): Mesh3d => ({ positions, indices, origin }) as unknown as Mesh3d;
  const w = buildWalls(grid, origin, 'depth');
  return { grid, tiles: takeDirtyTiles(grid, origin, 'depth').map((t) => mesh(t.positions, t.indices ?? (t.flat ? fanIndices(t.cols, t.rows) : gridIndices(t.cols, t.rows)))), walls: mesh(w.positions, w.indices) };
}
/** 높이 지도를 화면과 같은 두 삼각형으로 나눠 적분한 부피 */
function heightVolume(g: HeightGrid): number {
  const s = g.spec;
  const h = (i: number, j: number): number => g.h[j * s.nx + i]! - s.bottom;
  let sum = 0;
  for (let j = 0; j + 1 < s.ny; j++) for (let i = 0; i + 1 < s.nx; i++) sum += 2 * h(i, j) + h(i + 1, j) + 2 * h(i + 1, j + 1) + h(i, j + 1);
  return (sum * s.dx * s.dy) / 6;
}
function readStl(b: ArrayBuffer): { head: string; tris: number[][]; volume: number; open: number; badNormals: number } {
  const v = new DataView(b);
  const n = v.getUint32(80, true);
  expect(b.byteLength).toBe(84 + n * 50);
  const tris: number[][] = [];
  const edges = new Map<string, number>();
  let six = 0;
  let badNormals = 0;
  for (let t = 0; t < n; t++) {
    const f = Array.from({ length: 12 }, (_, k) => v.getFloat32(84 + t * 50 + k * 4, true));
    tris.push(f);
    const [p, q, r] = [f.slice(3, 6), f.slice(6, 9), f.slice(9, 12)] as [number[], number[], number[]];
    const c = [0, 1, 2].map((a) => (q[(a + 1) % 3]! - p[(a + 1) % 3]!) * (r[(a + 2) % 3]! - p[(a + 2) % 3]!) - (q[(a + 2) % 3]! - p[(a + 2) % 3]!) * (r[(a + 1) % 3]! - p[(a + 1) % 3]!));
    six += p.reduce((s, x, a) => s + x * c[a]!, 0);
    const l = Math.hypot(...c);
    if (!(l > 0) || Math.hypot(...c.map((x, a) => x / l - f[a]!)) > 1e-2) badNormals++;
    for (const [a, z] of [[p, q], [q, r], [r, p]] as const) {
      const [i, j] = [a.join(), z.join()];
      if (i === j) edges.set('점', 1);
      const [key, d] = i < j ? [`${i}|${j}`, 1] : [`${j}|${i}`, -1];
      edges.set(key, (edges.get(key) ?? 0) + d);
    }
  }
  return { head: new TextDecoder().decode(new Uint8Array(b, 0, 80)).replace(/\0+$/, ''), tris, volume: six / 6, open: [...edges.values()].filter((d) => d !== 0).length, badNormals };
}
/** 목표 모양으로 열면 이 앱의 한 면짜리 STL로 보나 */
const lookOwn = (b: ArrayBuffer): string | null => readTarget(b).own;
const flat = (d: number): SimTool => ({ kind: 'flat', diameter: d, corner: 0, angle: 118 });
const box = (x: number, y: number, z: number, x1: number, y1: number, z1: number) => ({ min: [x, y, z], max: [x1, y1, z1] });

describe('깎은 모양 STL', () => {
  it.each([
    ['깎지 않은 소재', '', flat(4), box(0, 0, -10, 40, 20, 0), 100],
    ['막힌 홈', 'G0 X-5 Y10 Z5\nG1 Z-3 F100\nX30\nG0 Z5', flat(4), box(0, 0, -10, 40, 20, 0), 100],
    ['관통한 홈과 구멍(옆으로 터짐)', 'G0 X10 Y-5 Z5\nG1 Z-12 F100\nY12\nG0 Z5\nG0 X30 Y10\nG1 Z-12\nG0 Z5', flat(6), box(0, 0, -10, 40, 20, 0), 100],
    ['판을 둘로 자름', 'G0 X20 Y-5 Z5\nG1 Z-12 F100\nY25\nG0 Z5', flat(3), box(0, 0, -10, 40, 20, 0), 100],
    ['볼 끝 비탈, 바닥이 32비트로 딱 떨어지지 않는 소재', 'G0 X-5 Y6.1 Z30\nG1 Z19.7 F100\nX60 Y14\nG1 Z12.3\nX-5\nG0 Z40', { kind: 'ball', diameter: 8, corner: 4, angle: 118 } as SimTool, box(0.1, 0.2, 12.7, 53.3, 20.1, 31.75), 90],
  ])('%s: 닫힌 입체이고 부피가 높이 지도의 것과 같다', (_name, program, tool, b, cells) => {
    const { grid, tiles, walls } = cut(program, gridFor(b, cells), tool);
    const s = stockStl(tiles, walls, 'mm');
    const r = readStl(s.data);
    expect(r.head).toBe('OpenCAD NC viewer - stock (mm)');
    expect(r.head.startsWith('solid')).toBe(false);
    expect([r.open, r.badNormals, r.tris.length]).toEqual([0, 0, s.triangles]);
    const want = heightVolume(grid);
    expect(Math.abs(s.volume / want - 1)).toBeLessThan(1e-5);
    expect(Math.abs(r.volume / want - 1)).toBeLessThan(1e-4);
    // 좌표는 장면 좌표 그대로
    const xs = r.tris.flatMap((t) => [t[3]!, t[6]!, t[9]!]);
    expect([Math.min(...xs), Math.max(...xs)].map((v) => Number(v.toFixed(3)))).toEqual([b.min[0], b.max[0]]);
    expect(s.shift).toEqual([0, 0, 0]);
  });

  it('손셈: 40 × 20 × 10 소재의 폭 4 막힌 홈(관통 없음)은 바닥을 부채꼴로 — 깎지 않은 소재는 모서리 마디만큼의 삼각형', () => {
    const whole = cut('', gridFor(box(0, 0, -10, 40, 20, 0), 40), flat(4));
    const s = stockStl(whole.tiles, whole.walls, 'mm');
    // 가장자리 칸 120: 윗면 부채 120 + 바닥 부채 120 + 옆면 240
    expect([s.triangles, Math.round(s.volume * 1e6) / 1e6]).toEqual([480, 8000]);
  });

  it('원점에서 1 km보다 먼 소재는 1,000의 배수를 빼 담는다(32비트 수로 뭉개지지 않게)', () => {
    const { tiles, walls } = cut('', gridFor(box(2_000_300, 0, -10, 2_000_340, 20, 0), 40), flat(4));
    const s = stockStl(tiles, walls, 'mm');
    expect(s.shift).toEqual([2_000_000, 0, 0]);
    const xs = readStl(s.data).tris.flatMap((t) => [t[3]!, t[6]!, t[9]!]);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([300, 340]);
  });

  it('582차: 고른 면의 그물(행렬이 붙음)은 3D에서 보이는 공작물 자리로 담고, 머리글에 면 하나만 깎은 것임을 적는다', () => {
    const { grid, tiles, walls } = cut('G0 X-5 Y10 Z5\nG1 Z-3 F100\nX30\nG0 Z5', gridFor(box(0, 0, -10, 40, 20, 0), 60), flat(4));
    // X 둘레로 90° 선 면, 원점 (3000000, 5, 7): 면의 (x, y, z) → (3000000 + x, 5 - z, 7 + y)
    const matrix = Float64Array.from([1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 3_000_000, 5, 7, 1]);
    const put = (m: Mesh3d): Mesh3d => ({ ...m, matrix });
    const s = stockStl(tiles.map(put), put(walls), 'mm', true);
    const r = readStl(s.data);
    expect([r.head, r.open, r.badNormals, s.shift]).toEqual(['OpenCAD NC viewer - stock, one face only (mm)', 0, 0, [3_000_000, 0, 0]]);
    expect(Math.abs(r.volume / heightVolume(grid) - 1)).toBeLessThan(1e-4);
    const range = (a: number): number[] => {
      const v = r.tris.flatMap((t) => [t[3 + a]!, t[6 + a]!, t[9 + a]!]);
      return [Math.min(...v), Math.max(...v)].map((x) => Math.round(x * 1e3) / 1e3);
    };
    expect([range(0), range(1), range(2)]).toEqual([[0, 40], [5, 15], [7, 27]]);
  });

  it('610차: 모든 면을 합친 그물은 장면의 자리 그대로 담고, 머리글이 한 면짜리와 갈린다(그것으로 견줄 때 마디의 높이로 읽지 않게)', () => {
    // 원점 (3000010, 0, 0)에서 한 변 20인 정육면체를 두 그물로 나눈 것: 앞의 것은 아래 반, 뒤의 것은 위 반의 삼각형
    const p = Float32Array.from([-10, -10, -10, 10, -10, -10, 10, 10, -10, -10, 10, -10, -10, -10, 10, 10, -10, 10, 10, 10, 10, -10, 10, 10]);
    const t = [0, 2, 1, 0, 3, 2, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7, 4, 5, 6, 4, 6, 7];
    const part = (ids: number[]): Mesh3d => ({ id: 'sim-whole-0', positions: p, indices: Uint32Array.from(ids), color: [1, 1, 1, 1], origin: [3_000_010, 0, 0] });
    const s = wholeStl([part(t.slice(0, 15)), part(t.slice(15))], 2, true, 'mm');
    const r = readStl(s.data);
    expect([r.head, r.open, r.badNormals, r.volume, s.volume, s.shift]).toEqual(['OpenCAD NC viewer - merged stock, 2 faces, some left out (mm)', 0, 0, 8000, 8000, [3_000_000, 0, 0]]);
    expect(lookOwn(s.data)).toBeNull();
    expect(readStl(wholeStl([part(t)], 3, false, 'inch').data).head).toBe('OpenCAD NC viewer - merged stock, 3 faces (in)');
    // 한 면짜리는 이 앱의 것으로 알아본다(인치도 — 전에는 머리글의 in을 inch로 찾아 놓쳤다)
    const { tiles, walls } = cut('', gridFor(box(0, 0, -1, 4, 2, 0), 40), flat(1));
    expect(['mm', 'inch'].map((u) => lookOwn(stockStl(tiles, walls, u).data))).toEqual(['mm', 'inch']);
  });
});

describe('내려받기', () => {
  const clicks: { name: string; blob: Blob }[] = [];
  const start = { create: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'), revoke: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL') };
  let made: Blob[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    clicks.length = env.exports.length = 0;
    made = [];
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: (b: Blob) => `blob:x/${made.push(b)}` });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: () => {} });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push({ name: this.download, blob: made.at(-1)! });
    });
  });
  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    env.framed = false;
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    for (const [k, d] of [['createObjectURL', start.create], ['revokeObjectURL', start.revoke]] as const) {
      if (d) Object.defineProperty(URL, k, d);
      else delete (URL as unknown as Record<string, unknown>)[k];
    }
  });
  const said = (): string[] => [...document.querySelectorAll('.toast')].map((t) => [...t.childNodes].filter((n) => !(n instanceof HTMLButtonElement)).map((n) => n.textContent).join(''));

  it('이름은 문서 이름의 줄기 + 꼬리(그림 저장과 같은 다듬기), 형식·알림·통계', () => {
    const d = doc('job:1.nc', MILL);
    saveTable(d, 'tools');
    saveTable(d, 'holes');
    const { tiles, walls } = cut('', gridFor(box(0, 0, -10, 40, 20, 0), 40), flat(4));
    saveStock(d, tiles, walls);
    expect(clicks.map((c) => [c.name, c.blob.type])).toEqual([['job_1-tools.csv', 'text/csv;charset=utf-8'], ['job_1-holes.csv', 'text/csv;charset=utf-8'], ['job_1-stock.stl', 'model/stl']]);
    expect(env.exports).toEqual(['csv', 'csv', 'stl']);
    expect(said()).toEqual(['표를 CSV로 저장했습니다.', '깎은 모양을 STL로 저장했습니다(삼각형 480개 · 부피 8,000 mm³).']);
  });

  it('다른 웹페이지에 넣은 화면(iframe)은 저장이 막혔을 때 푸는 길을 함께 적고, 만들지 못하면 까닭을 알린다', () => {
    env.framed = true;
    const d = doc('a.nc', MILL);
    saveTable(d, 'tools');
    expect(said()).toEqual(['표를 CSV로 저장했습니다. 내려받은 파일이 없으면 이 화면을 넣은 웹페이지가 저장을 막은 것이니, 새 창에서 열어 저장하십시오.']);
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: () => { throw new RangeError('Array buffer allocation failed'); } });
    saveTable(d, 'tools');
    expect(said().at(-1)).toMatch(/^파일을 저장하지 못했습니다: /);
    expect(env.exports).toEqual(['csv']);
  });
});
