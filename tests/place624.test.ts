/**
 * 624차: 프로그램을 옮기고 · 돌리고 · 뒤집고 · 여러 벌 놓기(src/place.ts). 바뀌어야 하는 줄은 손으로 적은 글이고, 바뀌지 않아야 하는 줄이 하나라도 바뀌면 목록에 더 나온다.
 * 지은 파일은 다시 읽어 처음 길을 옮긴 것과 같은지까지 본다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import type { NcPayload } from '../src/app/protocol';
import { makePlaced, samePlaced, toolCalls, writeNum, type PlaceAsk } from '../src/place';

const bytes = (t: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(t);
const read = (t: string, dialect: string, nc: object = {}): NcPayload => parseForView('a.nc', bytes(t), { dialect, ...nc } as never).nc!;
const end = <T>(g: Generator<void, T>): T => {
  let s = g.next();
  while (!s.done) s = g.next();
  return s.value;
};
const ASK: PlaceAsk = { move: [0, 0, 0], turn: 0, center: [0, 0], mirror: null, mirrorAt: 0, count: [1, 1], pitch: [0, 0], order: 'tool', only: null, way: 'write' };
/** 바뀐 줄 「새 줄 번호 글」과 조심할 것. 짓지 않았으면 「줄 까닭」 */
function place(text: string, ask: Partial<PlaceAsk>, dialect = 'fanuc', nc: object = {}): { rows: string[]; notes: string[]; text: string; said: ReturnType<typeof samePlaced> } | string {
  const was = read(text, dialect, nc);
  const r = end(makePlaced(was, bytes(text), { ...ASK, ...ask }, 'integerUnits' in nc));
  if (!r.ok) return `${r.whys[0]!.line + 1} ${r.whys[0]!.text}`;
  const out = new TextDecoder().decode(r.made.bytes);
  const said = samePlaced(was, read(out, dialect, nc), r.made);
  return { rows: r.made.rows.map((x) => `${x.at + 1} ${x.text}`), notes: r.made.notes.map((n) => `${n.line + 1} ${n.text}`), text: out, said };
}
const made = (...a: Parameters<typeof place>): Exclude<ReturnType<typeof place>, string> => {
  const r = place(...a);
  if (typeof r === 'string') throw new Error(r);
  expect(r.said).toHaveProperty('moves');
  return r;
};

const PART = `O1 (X10. Y20.)
G21 G17 G90
T1 M6
G0 G54 X-5. Y0 S3000 M3
G43 H1 Z50.
Z2.
G1 Z-3. F100
G41 D1 X0. F300
Y20.
G2 X10. Y30. R10.
G3 X40.500 Y30. I15.25 J0.
G40 Y-10.
G0 Z50.
M5
G4 X1.5
G53 Z0.
T2 M6
G0 X10. Y10. S1000 M3
G43 H2 Z50.
G98 G81 Z-10. R2. F80
X30.
G80
G91 G28 Z0
G28 X0 Y0
M30
`;

describe('좌표를 고쳐 적기', () => {
  it('옮기기: 자리만 옮긴다. 주석, 시간(G4 X), 기계 좌표(G53), G91의 중간점, I J, 반지름은 그대로다', () => {
    expect(made(PART, { move: [100, 0.5, -2] }).rows).toEqual([
      '4 G0 G54 X95. Y0.5 S3000 M3', '5 G43 H1 Z48.', '6 Z0.', '7 G1 Z-5. F100', '8 G41 D1 X100. F300', '9 Y20.5', '10 G2 X110. Y30.5 R10.', '11 G3 X140.500 Y30.5 I15.25 J0.', '12 G40 Y-9.5', '13 G0 Z48.',
      '18 G0 X110. Y10.5 S1000 M3', '19 G43 H2 Z48.', '20 G98 G81 Z-12. R0. F80', '21 X130.',
    ]);
  });

  it('거울: 원호와 보정의 쪽을 바꾸고 I의 부호를 뒤집는다. 도는 쪽이 바뀌므로 하향 절삭이 상향이 된다고 알린다', () => {
    const r = made(PART, { mirror: 'X', mirrorAt: 20 });
    expect(r.rows.slice(0, 5)).toEqual(['4 G0 G54 X45. Y0 S3000 M3', '8 G42 D1 X40. F300', '10 G3 X30. Y30. R10.', '11 G2 X-0.500 Y30. I-15.25 J0.', '18 G0 X30. Y10. S1000 M3']);
    const g = end(makePlaced(read(PART, 'fanuc'), bytes(PART), { ...ASK, mirror: 'X' }));
    expect(g.ok && g.made.climbs).toBe(true);
    const screw = 'G21 G90\nT1 M6\nG0 X0 Y0 S500 M3\nZ1.\nG3 X0 Y0 Z-1. I5. F50\nG0 Z9.\nG84 X20. Z-5. R2. F500\nG80\nM30\n';
    expect(made(screw, { mirror: 'Y' }).notes).toEqual(['5 나선으로 도는 원호가 있습니다. 나사를 깎는 길이면 뒤집힌 뒤에는 왼나사가 됩니다.', '7 탭은 도는 쪽을 그대로 둡니다. 뒤집은 부품에도 처음과 같은 쪽 나사가 납니다.']);
  });

  it('90도: X와 Y의 글자를 바꾸고, G18의 원호는 G19의 반대쪽이 된다', () => {
    expect(made(PART, { turn: 90 }).rows.slice(0, 5)).toEqual(['4 G0 G54 X0. Y-5. S3000 M3', '8 G41 D1 Y0. F300', '9 X-20.', '10 G2 X-30. Y10. R10.', '11 G3 X-30. Y40.500 I0. J15.25']);
    expect(made('G21 G90\nT1 M6\nG0 X0 Y0 Z1. S500 M3\nG18 G2 X10. Z1. I5. K0 F50\nG17\nG0 Z10.\nM30\n', { turn: 90 }).rows).toEqual(['4 G19 G3 Y10. Z1. J5. K0 F50']);
  });

  it('비스듬히: 적지 않은 축을 함께 적고, 반원의 R은 I J로 바꾼다. 부프로그램은 한 번만 고친다', () => {
    const r = made('G21 G90\nT1 M6\nG0 X0 Y0 Z1. S500 M3\nG1 X20. F50\nY10.\nG2 X40. Y10. R10.\nG3 X45. Y15. R5.\nM98 P100 L2\nG90 G0 Z9.\nM30\nO100\nG91 G1 X10.\nX-10.\nM99\n', { turn: 30 });
    expect(r.rows).toEqual(['4 G1 X17.321 Y10. F50', '5 X12.321 Y18.66', '6 G2 X29.641 Y28.66 I8.66 J5.', '7 G3 X31.471 Y35.49 R5.', '12 G91 G1 X8.66 Y5.', '13 X-8.66 Y-5.']);
    expect(r.notes).toEqual(['0 돌린 좌표는 소수 3자리에서 반올림했습니다.']);
  });

  it('여러 벌: 벌 사이에서 앞 벌이 바꾼 상태를 되돌리고, 공구를 부르는 준비는 한 번만 적는다', () => {
    const two = 'G21 G90\nT1\nM6\nG0 X0 Y0 S900 M3\nZ5.\nG1 Z-1. F50\nX9.\nG0 Z5.\nG91 G28 Z0\n(NEXT)\nT2\nM6\nG90 G0 X3. Y0 S800 M3\nZ5.\nG1 Z-1. F60\nG0 Z5.\nM30\n';
    const tool = made(two, { count: [2, 1], pitch: [50, 0] });
    expect(tool.text.split('\n').slice(9, 20)).toEqual(['G90', 'G0 X50. Y0 S900 M3', 'Z5.', 'G1 Z-1. F50', 'X59.', 'G0 Z5.', 'G91 G28 Z0', '(NEXT)', 'T2', 'M6', 'G90 G0 X3. Y0 S800 M3']);
    // 마지막 공구가 켠 절삭유는 둘째 벌의 첫 공구 앞에서 끈다(처음에도 끈 채로 깎는다)
    expect(made(two.replace('S800 M3', 'S800 M3 M8'), { count: [2, 1], pitch: [50, 0], order: 'part' }).text).toContain('G0 Z5.\nM9\nT1\nM6');
    // 부품마다면 T를 적은 앞줄부터 되풀이한다: M6만 되풀이하면 앞 벌의 T2를 다시 부른다
    expect(made(two, { count: [1, 2], pitch: [0, 40], order: 'part' }).text.split('\n').slice(16, 20)).toEqual(['T1', 'M6', 'G0 X0 Y40. S900 M3', 'Z5.']);
    expect(place(two, { count: [2, 1] })).toContain('벌 사이의 간격이 0이라');
    expect(place(two.replace('G0 Z5.\nG91 G28 Z0\n', ''), { count: [2, 1], pitch: [50, 0] })).toMatchObject({ said: { what: '높이' } });
  });

  it('고른 공구만 옮긴다', () => {
    expect(end(toolCalls(read(PART, 'fanuc')))).toEqual([{ line: 2, tool: 1 }, { line: 16, tool: 2 }]);
    expect(made(PART, { move: [1, 0, 0], only: new Set([1]) }).rows).toEqual(['18 G0 X11. Y10. S1000 M3', '21 X31.']);
  });

  it('짐작하지 않는 것: 줄과 까닭을 말하고 짓지 않는다', () => {
    const at = (body: string, ask: Partial<PlaceAsk> = { move: [5, 0, 0] }, dialect = 'fanuc'): string => String(place(`G21 G90\nT1 M6\nG0 X0 Y0 Z5. S500 M3\n${body}\nG0 Z5.\nM30\nO100\nG1 X5. F50\nM99\n`, ask, dialect)).replace(/[.(].*$/, '');
    expect([
      at('#1=5.\nG1 X#1 F50'),
      at('G92 X0 Y0'),
      at('G68 X0 Y0 R30.\nG1 X5. F50\nG69'),
      at('G1 A5. F50'),
      at('M98 P7'),
      at('M98 P100\nG91\nM98 P100\nG90'),
      at('G91 G28 Y0\nG90', { turn: 90 }),
      at('/G91'),
      at('G1 X1. X2. F50'),
      at('G52 X5.\nG1 X1. F50\nG52 X0', { turn: 90 }),
      at('G91 G1 X5. F50\nG53 X0\nX3.\nG90 X2.', { turn: 20 }),
    ]).toEqual([
      '5 고쳐야 하는 자리에 변수나 식이 있습니다',
      '4 「G92」이',
      '4 프로그램이 「G68」',
      '4 회전축을 쓰는 줄입니다',
      '4 부프로그램 O7을',
      '11 이 줄은 지날 때마다 다르게 고쳐야 해서 한 글로 적을 수 없습니다',
      '4 한 축만 기준점으로 보내는 줄입니다',
      '4 건너뛰기 표시',
      '4 한 줄에 같은 낱말을 두 번 적었습니다',
      '4 G52에 한 축만 적어, 돌리면 다른 축에 남은 값을 알 수 없습니다',
      '7 이 줄에서 적지 않은 축의 자리를 몰라, 비스듬히 돌린 좌표를 적을 수 없습니다',
    ]);
  });

  it('수의 꼴: 뒤의 0과 앞의 0을 뺀 꼴을 지키고, 소수점 없는 수는 읽은 설정대로 셈해 소수점을 넣는다', () => {
    expect([writeNum(15.5, 'X10.500'.slice(1), 3, false), writeNum(0.25, '.5', 3, false), writeNum(5, '5', 3, true), writeNum(5, '5', 3, false), writeNum(-0.0001, '1.', 3, false), writeNum(7.25, '+1.', 3, false)]).toEqual(['15.500', '.25', '5', '5.', '0.', '+7.25']);
    const r = made('G21 G90\nT1 M6\nG0 X1000 Y0 Z5000 S500 M3\nG1 X2500 F100\nM30\n', { move: [1, 0, 0] }, 'fanuc', { integerUnits: true });
    expect(r.rows).toEqual(['3 G0 X2. Y0 Z5000 S500 M3', '4 G1 X3.5 F100']);
    expect(r.notes[0]).toContain('소수점 없이 적은 좌표가 있습니다.');
  });
});

describe('컨트롤러의 기능 넣기', () => {
  it('돌리기: 원점과 기준점을 다루는 줄마다 끄고 다시 켠다. 같은 줄의 G54는 앞으로 나온다', () => {
    const r = made(PART, { turn: 30, move: [5, 0, 0], way: 'code' });
    expect(r.rows).toEqual(['4 G52 X5. Y0. Z0.', '5 G54', '6 G17 G68 X0. Y0. R30.', '7 G0 X-5. Y0 S3000 M3', '19 G69', '22 G17 G68 X0. Y0. R30.', '28 G69', '31 G90 G52 X0. Y0. Z0.']);
    expect(r.notes[0]).toContain('24 좌표 회전이나 거울을 끈 뒤 X · Y를 G91로');
    expect(made(PART, { mirror: 'Y', way: 'code' }, 'haas').rows.filter((x) => /G10[01]/.test(x))).toEqual(['5 G101 Y0.', '18 G100 Y0.', '21 G101 Y0.', '27 G100 Y0.']);
  });

  it('여러 벌: 깎는 줄을 부프로그램으로 옮기고 G52로 옮겨 부른다. 변수가 든 줄도 옮긴다', () => {
    const r = made('%\nO1\n#1=12.\nT1 M6\nG0 X0 Y0 Z5. S500 M3\nG1 X#1 F50\nG0 Z5.\nM30\n%\n', { count: [2, 1], pitch: [40, 0], way: 'code' });
    expect(r.text).toBe('%\nO1\n#1=12.\nT1 M6\nG52 X0. Y0. Z0.\nM98 P1001\nG90 G52 X40. Y0. Z0.\nM98 P1001\nG90 G52 X0. Y0. Z0.\nM30\nO1001\nG0 X0 Y0 Z5. S500 M3\nG1 X#1 F50\nG0 Z5.\nM99\n%\n');
  });

  it('Sinumerik은 TRANS · AROT · AMIRROR로 옮기고, 받지 않는 컨트롤러에는 넣지 않는다', () => {
    const sie = 'N10 G71 G90 G17\nN20 T1 D1\nN30 S1000 M3\nN40 G0 G54 X0 Y0\nN50 Z2\nN60 G1 Z-2 F100\nN70 G3 X30 Y10 CR=20\nN80 G0 Z50\nN90 M30\n';
    expect(made(sie, { turn: 30, move: [10, 5, 1], way: 'code' }, 'siemens').rows).toEqual(['4 TRANS X10. Y5. Z1.', '5 AROT RPL=30.', '11 TRANS']);
    expect([place(PART, { turn: 30, way: 'code' }, 'linuxcnc'), place('G21 G90\nG0 X1 Y1\nM2\n', { move: [1, 0, 0], way: 'code' }, 'grbl')].map((x) => String(x).slice(0, 13))).toEqual(['0 이 컨트롤러에는 그렇', '0 이 컨트롤러에는 그렇']);
    expect(String(place(PART.replace('G40 Y-10.', 'Y-10.'), { mirror: 'X', way: 'code' }))).toContain('반경 보정을 켠 채로');
    // 이 파일에 없는 매크로는 해석기가 그리지 못해 견줌도 볼 수 없다: 켜기 앞에서 부르면 짓지 않는다
    // 한 축만 거울이면 좌표 회전의 방향도 뒤집히는 컨트롤러가 있다. 고쳐 적는 것은 된다
    expect(String(place(PART, { turn: 30, mirror: 'X', way: 'code' }))).toMatch(/도는 방향이 반대가 되는 컨트롤러/);
    expect(String(place(PART, { turn: 30, mirror: 'X' }))).not.toMatch(/도는 방향/);
    expect(String(place(PART.replace('G0 G54 X-5.', 'G65 P9010 X1. Y1.\nG0 G54 X-5.'), { turn: 30, way: 'code' }))).toMatch(/^4 좌표 회전이나 거울을 켠 뒤의 첫 이동은/);
  });
});

it('다시 읽어 견주기: 지은 글에서 자리 하나, 도는 쪽, 보정의 쪽, 줄 하나가 다르면 그 줄을 말한다', () => {
  const was = read(PART, 'fanuc');
  const r = end(makePlaced(was, bytes(PART), { ...ASK, turn: 30 }));
  if (!r.ok) throw new Error();
  const text = new TextDecoder().decode(r.made.bytes);
  const broken = (from: RegExp, to: string): string => {
    const t = text.replace(from, to);
    expect(t).not.toBe(text);
    const said = samePlaced(was, read(t, 'fanuc'), r.made);
    return 'what' in said ? `${said.line + 1} ${said.what}` : '같음';
  };
  expect(samePlaced(was, read(text, 'fanuc'), r.made)).toHaveProperty('moves');
  // 625차: H를 틀리게 적은 것은 처음 파일에 없던 경고로 먼저 걸린다(전에는 화면이 넘기는 자료의 이름과 달라 경고를 견주지 않았다)
  expect([broken(/X-10\. Y17\.321/, 'X-10. Y17.33'), broken(/G3 X/, 'G2 X'), broken(/G41/, 'G42'), broken(/F80/, 'F81'), broken(/H2/, 'H1')]).toEqual(['9 반올림', '11 원호', '8 반경 보정', '20 이송', '19 경고']);
});
